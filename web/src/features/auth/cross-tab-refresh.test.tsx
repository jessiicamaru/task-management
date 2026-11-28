import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeUser } from '../../test/msw/fixtures';
import { API, apiError, REFRESH_TOKEN_KEY } from '../../test/msw/handlers';
import { setupMswServer } from '../../test/msw/server';

const server = setupMswServer();

/*
 * #138. Two tabs are two copies of the app's modules sharing one localStorage: `vi.resetModules()`
 * between imports gives each its own session, API client and single-flight state, as two tabs have.
 * jsdom has no Web Locks API, so a minimal LockManager (one queue per lock name, like the browser's
 * exclusive mode) stands in for it.
 */
function installLocks() {
  const queues = new Map<string, Promise<unknown>>();
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: (name: string, work: () => Promise<unknown>) => {
        const previous = queues.get(name) ?? Promise.resolve();
        const result = previous.then(work, work);
        queues.set(
          name,
          result.catch(() => undefined),
        );
        return result;
      },
    },
  });
}

/** One tab's modules: a fresh copy of the session, the providers and the API client. */
async function loadTab() {
  vi.resetModules();
  const [{ useAuth }, { Providers }, client] = await Promise.all([
    import('./session'),
    import('../../app/providers'),
    import('../../lib/api-client'),
  ]);
  return { useAuth, Providers, client };
}

function startTab({ useAuth, Providers, client }: Awaited<ReturnType<typeof loadTab>>) {
  const tab = renderHook(() => useAuth(), {
    wrapper: ({ children }) => <Providers>{children}</Providers>,
  });
  return { ...tab, request: client.request, ApiError: client.ApiError };
}

async function openTab() {
  return startTab(await loadTab());
}

/** A server that rotates refresh tokens and treats a replayed one as theft, like the real API. */
function rotatingServer() {
  const presented: string[] = [];
  let current = 0;
  let validFrom = 0;
  server.use(
    http.post(`${API}/auth/refresh`, async ({ request }) => {
      const { refreshToken } = (await request.json()) as { refreshToken: string };
      presented.push(refreshToken);
      if (refreshToken !== `rt_${current}`) return apiError(401, 'invalid_token');
      await new Promise((resolve) => setTimeout(resolve, 20));
      current += 1;
      return HttpResponse.json({
        accessToken: `at_${current}`,
        refreshToken: `rt_${current}`,
        expiresIn: 900,
      });
    }),
    http.get(`${API}/auth/me`, () => HttpResponse.json({ user: makeUser() })),
    http.get(`${API}/projects`, ({ request }) => {
      const n = Number(request.headers.get('Authorization')?.replace('Bearer at_', ''));
      if (!(n >= validFrom)) return apiError(401, 'token_expired');
      return HttpResponse.json({
        data: [],
        pagination: { nextCursor: null, hasMore: false, limit: 20 },
      });
    }),
  );
  return {
    presented,
    expireAccessTokens: () => {
      validFrom = current + 1;
    },
  };
}

beforeEach(() => {
  localStorage.setItem(REFRESH_TOKEN_KEY, 'rt_0');
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'locks');
});

describe('two tabs starting at once', () => {
  it('refresh one after the other, each with the token the other just stored, and both stay signed in', async () => {
    installLocks();
    const { presented } = rotatingServer();

    // Loaded one after the other (each needs its own module copy), then started together.
    const firstModules = await loadTab();
    const secondModules = await loadTab();
    const first = startTab(firstModules);
    const second = startTab(secondModules);

    await waitFor(() => expect(first.result.current.status).toBe('authenticated'));
    await waitFor(() => expect(second.result.current.status).toBe('authenticated'));
    // No token presented twice: the server never saw a replay.
    expect(presented).toEqual(['rt_0', 'rt_1']);
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBe('rt_2');
  });
});

describe('a refresh that fails for another reason than the session ending', () => {
  it.each([
    ['a network error', () => HttpResponse.error()],
    ['a 503 while the API restarts', () => apiError(503, 'service_unavailable')],
    ['a 429 from the rate limiter', () => apiError(429, 'rate_limited')],
  ])('keeps the session after %s, and the request reports that error', async (_what, reply) => {
    installLocks();
    const api = rotatingServer();
    const tab = await openTab();
    await waitFor(() => expect(tab.result.current.status).toBe('authenticated'));

    api.expireAccessTokens();
    server.use(http.post(`${API}/auth/refresh`, reply));
    const error: unknown = await tab.request('/api/v1/projects').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(tab.ApiError);
    expect((error as { status: number }).status).not.toBe(401);
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBe('rt_1');
    expect(tab.result.current.status).toBe('authenticated');
  });

  it('starts signed out but keeps the token when the API is down at load, so the next load restores it', async () => {
    server.use(http.post(`${API}/auth/refresh`, () => apiError(503, 'service_unavailable')));

    const tab = await openTab();

    await waitFor(() => expect(tab.result.current.status).toBe('unauthenticated'));
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBe('rt_0');
  });

  it('still ends the session when the server refuses the refresh token (401)', async () => {
    server.use(http.post(`${API}/auth/refresh`, () => apiError(401, 'invalid_token')));

    const tab = await openTab();

    await waitFor(() => expect(tab.result.current.status).toBe('unauthenticated'));
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
  });
});
