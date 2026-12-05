import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { useAuth } from './session';
import { Providers } from '../../app/providers';
import { makeUser } from '../../test/msw/fixtures';
import { API, apiError, cookieJar, SESSION_HINT_KEY, signedInAs } from '../../test/msw/handlers';
import { setupMswServer } from '../../test/msw/server';

const server = setupMswServer();

const renderSession = () =>
  renderHook(() => useAuth(), { wrapper: ({ children }) => <Providers>{children}</Providers> });

/** Everything script can read: no refresh token may be in it (#152). */
const readableByScript = () =>
  JSON.stringify({ ...localStorage, ...sessionStorage, cookie: document.cookie });

describe('session lifecycle', () => {
  it('starts signed out when the refresh cookie is refused, and forgets the hint', async () => {
    localStorage.setItem(SESSION_HINT_KEY, '1');
    cookieJar.refresh = 'rt_revoked';
    server.use(http.post(`${API}/auth/refresh`, () => apiError(401, 'invalid_token')));

    const { result } = renderSession();

    await waitFor(() => expect(result.current.status).toBe('unauthenticated'));
    expect(result.current.user).toBeNull();
    expect(localStorage.getItem(SESSION_HINT_KEY)).toBeNull();
  });

  it('does not try to refresh for a visitor who never signed in', async () => {
    const refresh = vi.fn(() => apiError(401, 'invalid_token'));
    server.use(http.post(`${API}/auth/refresh`, refresh));

    const { result } = renderSession();

    await waitFor(() => expect(result.current.status).toBe('unauthenticated'));
    expect(refresh).not.toHaveBeenCalled();
  });

  it('drops a refresh token a build before #152 left in localStorage', async () => {
    localStorage.setItem('tm_refresh_token', 'rt_legacy');

    const { result } = renderSession();

    await waitFor(() => expect(result.current.status).toBe('unauthenticated'));
    expect(localStorage.getItem('tm_refresh_token')).toBeNull();
  });

  it('logs in: keeps the user, and the refresh token stays in the cookie, out of reach of script', async () => {
    const user = makeUser();
    server.use(
      http.post(`${API}/auth/login`, ({ request }) => {
        cookieJar.set(request, 'rt_login');
        return HttpResponse.json({ accessToken: 'at_1', expiresIn: 900, user });
      }),
    );
    const { result } = renderSession();
    await waitFor(() => expect(result.current.status).toBe('unauthenticated'));

    await act(() => result.current.login({ email: user.email, password: 'pw' }));

    expect(result.current.status).toBe('authenticated');
    expect(result.current.user).toEqual(user);
    // Stored by the browser only because the login asked for credentials.
    expect(cookieJar.refresh).toBe('rt_login');
    expect(readableByScript()).not.toContain('rt_login');
    expect(localStorage.getItem(SESSION_HINT_KEY)).toBe('1');
  });

  it('a reload after login restores the session through the cookie', async () => {
    const user = makeUser();
    server.use(...signedInAs(user));

    const { result } = renderSession();

    await waitFor(() => expect(result.current.status).toBe('authenticated'));
    expect(result.current.user).toEqual(user);
    expect(cookieJar.refresh).toBe('rt_1');
  });

  it('logs out: the server revokes the cookie’s token, the session clears, other tabs are told', async () => {
    const posted = vi.spyOn(BroadcastChannel.prototype, 'postMessage');
    const revoked: (string | null)[] = [];
    const bodies: string[] = [];
    server.use(
      ...signedInAs(makeUser()),
      http.post(`${API}/auth/logout`, async ({ request }) => {
        revoked.push(cookieJar.sent(request));
        bodies.push(await request.text());
        cookieJar.set(request, null);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { result } = renderSession();
    await waitFor(() => expect(result.current.status).toBe('authenticated'));

    await act(() => result.current.logout());

    expect(revoked).toEqual(['rt_1']);
    expect(bodies).toEqual(['']);
    expect(cookieJar.refresh).toBeNull();
    expect(result.current.status).toBe('unauthenticated');
    expect(localStorage.getItem(SESSION_HINT_KEY)).toBeNull();
    expect(posted).toHaveBeenCalledWith('LOGOUT');
  });

  it('logs out locally even when the server cannot be reached', async () => {
    server.use(
      ...signedInAs(makeUser()),
      http.post(`${API}/auth/logout`, () => HttpResponse.error()),
    );
    const { result } = renderSession();
    await waitFor(() => expect(result.current.status).toBe('authenticated'));

    await act(() => result.current.logout());

    expect(result.current.status).toBe('unauthenticated');
    expect(localStorage.getItem(SESSION_HINT_KEY)).toBeNull();
  });
});
