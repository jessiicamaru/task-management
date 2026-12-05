import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { useAuth } from './session';
import { Providers } from '../../app/providers';
import { request } from '../../lib/api-client';
import { makeUser } from '../../test/msw/fixtures';
import { API, apiError, cookieJar, SESSION_HINT_KEY } from '../../test/msw/handlers';
import { setupMswServer } from '../../test/msw/server';

const server = setupMswServer();

/*
 * The regression test for the bug that logs a user out of every device (#53): refresh tokens rotate
 * and a replayed one revokes its whole family (#21), so if three requests that all hit an expired
 * access token each refreshed on their own, the second and third refresh would present an
 * already-rotated token and the server would end every session. The client must refresh once and
 * let all three wait for it.
 */
describe('silent refresh', () => {
  it('turns three concurrent 401 token_expired into exactly one POST /auth/refresh', async () => {
    localStorage.setItem(SESSION_HINT_KEY, '1');
    cookieJar.refresh = 'rt_0';
    const refreshesPresented: string[] = [];
    let current = 0;
    // Access tokens numbered below this have expired.
    let validFrom = 0;

    server.use(
      http.post(`${API}/auth/refresh`, async ({ request: req }) => {
        // Read when the request is sent, as the browser attaches the cookie.
        const refreshToken = cookieJar.sent(req) ?? '';
        refreshesPresented.push(refreshToken);
        // A replayed refresh token is theft: the server revokes the family and answers 401.
        if (refreshToken !== `rt_${current}`) return apiError(401, 'invalid_token');
        // Slow enough that all three expired requests are waiting on it at once.
        await new Promise((resolve) => setTimeout(resolve, 30));
        current += 1;
        cookieJar.set(req, `rt_${current}`);
        return HttpResponse.json({ accessToken: `at_${current}`, expiresIn: 900 });
      }),
      http.get(`${API}/auth/me`, () => HttpResponse.json({ user: makeUser() })),
      http.get(`${API}/projects`, ({ request: req }) => {
        // Only the newest access token is valid; anything older has expired.
        const n = Number(req.headers.get('Authorization')?.replace('Bearer at_', ''));
        if (!(n >= validFrom)) {
          return apiError(401, 'token_expired', 'Access token has expired');
        }
        return HttpResponse.json({
          data: [],
          pagination: { nextCursor: null, hasMore: false, limit: 20 },
        });
      }),
    );

    const { result } = renderHook(() => useAuth(), {
      wrapper: ({ children }) => <Providers>{children}</Providers>,
    });
    await waitFor(() => expect(result.current.status).toBe('authenticated'));
    expect(refreshesPresented).toEqual(['rt_0']); // the start-up refresh

    // The access token (at_1) expires while the user is idle.
    validFrom = current + 1;
    const pages = await Promise.all([
      request('/api/v1/projects'),
      request('/api/v1/projects'),
      request('/api/v1/projects'),
    ]);

    // One refresh, presenting the token the start-up refresh issued. A second one would replay rt_1,
    // which the server above treats as theft — and the session would end.
    expect(refreshesPresented).toEqual(['rt_0', 'rt_1']);
    expect(pages).toHaveLength(3);
    expect(result.current.status).toBe('authenticated');
  });
});
