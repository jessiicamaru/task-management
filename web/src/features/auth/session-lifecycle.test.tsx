import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { useAuth } from './session';
import { Providers } from '../../app/providers';
import { makeUser } from '../../test/msw/fixtures';
import { API, apiError, REFRESH_TOKEN_KEY, signedInAs } from '../../test/msw/handlers';
import { setupMswServer } from '../../test/msw/server';

const server = setupMswServer();

const renderSession = () =>
  renderHook(() => useAuth(), { wrapper: ({ children }) => <Providers>{children}</Providers> });

describe('session lifecycle', () => {
  it('starts signed out when the stored refresh token is refused, and forgets it', async () => {
    localStorage.setItem(REFRESH_TOKEN_KEY, 'rt_revoked');
    server.use(http.post(`${API}/auth/refresh`, () => apiError(401, 'invalid_token')));

    const { result } = renderSession();

    await waitFor(() => expect(result.current.status).toBe('unauthenticated'));
    expect(result.current.user).toBeNull();
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
  });

  it('logs in: keeps the user and stores the refresh token the server issued', async () => {
    const user = makeUser();
    server.use(
      http.post(`${API}/auth/login`, () =>
        HttpResponse.json({ accessToken: 'at_1', refreshToken: 'rt_login', expiresIn: 900, user }),
      ),
    );
    const { result } = renderSession();
    await waitFor(() => expect(result.current.status).toBe('unauthenticated'));

    await act(() => result.current.login({ email: user.email, password: 'pw' }));

    expect(result.current.status).toBe('authenticated');
    expect(result.current.user).toEqual(user);
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBe('rt_login');
  });

  it('logs out: revokes the refresh token on the server, clears the session, tells other tabs', async () => {
    const posted = vi.spyOn(BroadcastChannel.prototype, 'postMessage');
    const revoked: unknown[] = [];
    server.use(
      ...signedInAs(makeUser()),
      http.post(`${API}/auth/logout`, async ({ request }) => {
        revoked.push(await request.json());
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { result } = renderSession();
    await waitFor(() => expect(result.current.status).toBe('authenticated'));

    await act(() => result.current.logout());

    expect(revoked).toEqual([{ refreshToken: 'rt_1' }]);
    expect(result.current.status).toBe('unauthenticated');
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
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
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
  });
});
