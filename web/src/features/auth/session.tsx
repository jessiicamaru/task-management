import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import {
  ApiError,
  request,
  setAuthTokenGetter,
  setRefreshTokenHandler,
} from '../../lib/api-client';
import type { User } from '../../lib/api-types';
import { onSessionExpired, resetSessionExpiry } from '../../lib/session-expiry';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface AuthContextValue {
  user: User | null;
  status: AuthStatus;
  login: (credentials: { email: string; password: string }) => Promise<void>;
  register: (data: { email: string; password: string; name: string }) => Promise<void>;
  logout: () => Promise<void>;
  /** True when the session ended on its own (a 401 nobody could recover), not by logging out. */
  sessionExpired: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * The refresh token is an HttpOnly cookie (#152): script never sees it, the browser sends it to
 * /api/v1/auth/* and stores the rotated one. What is kept here is only a hint that a session may
 * exist, so a visitor who never signed in does not send a refresh that can only fail. It is not a
 * credential: forging it costs one 401.
 */
const SESSION_HINT_KEY = 'tm_session';
/** Where the refresh token lived before #152. Removed on load; never written again. */
const LEGACY_REFRESH_TOKEN_KEY = 'tm_refresh_token';

function hasSessionHint(): boolean {
  try {
    return localStorage.getItem(SESSION_HINT_KEY) !== null;
  } catch {
    return false;
  }
}

/** The cookie only travels when the request asks for it: the API is another origin locally. */
const WITH_COOKIE = { credentials: 'include' } as const;

function storage(action: (s: Storage) => void): void {
  try {
    action(localStorage);
  } catch {
    // Storage can be unavailable (private mode, quota); the hint is an optimisation only.
  }
}

// In-memory access token storage (never written to localStorage or sessionStorage)
let inMemoryAccessToken: string | null = null;
let singleFlightRefreshPromise: Promise<string | null> | null = null;

/**
 * Refreshes are serialised across every tab of the app, not only within one (#138). Refresh tokens
 * rotate, and presenting one that was already used revokes the whole family (#21). The cookie is
 * shared by every tab, so two tabs refreshing at once would both send the same token and sign the
 * user out everywhere. Inside the lock, the browser attaches the cookie the previous tab's refresh
 * just rotated. Browsers without the Web Locks API keep per-tab single flight only.
 */
const REFRESH_LOCK = 'tm-refresh';
function withRefreshLock<T>(work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks) {
    return navigator.locks.request(REFRESH_LOCK, work);
  }
  return work();
}

/** The server said the session is over. Anything else (no network, 5xx, 429) says nothing about it. */
const sessionEnded = (error: unknown) => error instanceof ApiError && error.status === 401;

export function getInMemoryAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setInMemoryAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [sessionExpired, setSessionExpired] = useState(false);
  const queryClient = useQueryClient();
  const broadcastChannelRef = useRef<BroadcastChannel | null>(null);

  const clearSession = useCallback(() => {
    inMemoryAccessToken = null;
    setUser(null);
    setStatus('unauthenticated');
    storage((s) => s.removeItem(SESSION_HINT_KEY));
    queryClient.clear();
  }, [queryClient]);

  // Single-flight silent refresh: one at a time in this tab, and across tabs through the lock.
  // Resolves to the new access token, or null when the server ended the session (401). Any other
  // failure is thrown, and the session hint is kept: a network blip, a restarting API or a rate
  // limit must not sign the user out (#138).
  const performSilentRefresh = useCallback(async (): Promise<string | null> => {
    if (singleFlightRefreshPromise) {
      return singleFlightRefreshPromise;
    }

    singleFlightRefreshPromise = withRefreshLock(async () => {
      try {
        // No body: the browser sends the refresh cookie and stores the rotated one.
        const response = await request<{ accessToken: string; expiresIn: number }>(
          '/api/v1/auth/refresh',
          { method: 'POST', auth: false, ...WITH_COOKIE },
        );

        inMemoryAccessToken = response.accessToken;
        return response.accessToken;
      } catch (error) {
        if (sessionEnded(error)) {
          clearSession();
          return null;
        }
        throw error;
      }
    }).finally(() => {
      singleFlightRefreshPromise = null;
    });

    return singleFlightRefreshPromise;
  }, [clearSession]);

  // Connect API client token getter & silent refresh interceptor
  useEffect(() => {
    setAuthTokenGetter(() => inMemoryAccessToken);
    setRefreshTokenHandler(performSilentRefresh);

    return () => {
      setAuthTokenGetter(() => null);
      setRefreshTokenHandler(null);
    };
  }, [performSilentRefresh]);

  // Many 401s, one redirect: clearing the session sends ProtectedRoute to /login once.
  useEffect(
    () =>
      onSessionExpired(() => {
        setSessionExpired(true);
        clearSession();
      }),
    [clearSession],
  );

  // Multi-tab logout sync
  useEffect(() => {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('auth_sync_channel');
      broadcastChannelRef.current = channel;

      channel.onmessage = (event) => {
        if (event.data === 'LOGOUT') {
          clearSession();
        }
      };

      return () => {
        channel.close();
      };
    }
  }, [clearSession]);

  // Bootstrap session on page load
  useEffect(() => {
    let isMounted = true;

    async function bootstrap() {
      // A token stored by a build before #152 is a readable credential: drop it. Its session ends
      // (sign in once more), which is the transition chosen in ADR 0008.
      storage((s) => s.removeItem(LEGACY_REFRESH_TOKEN_KEY));
      if (!hasSessionHint()) {
        if (isMounted) setStatus('unauthenticated');
        return;
      }

      try {
        const token = await performSilentRefresh();
        if (!token) {
          if (isMounted) setStatus('unauthenticated');
          return;
        }

        const meResponse = await request<{ user: User }>('/api/v1/auth/me', {
          auth: token,
        });

        if (isMounted) {
          setUser(meResponse.user);
          setStatus('authenticated');
          resetSessionExpiry();
          setSessionExpired(false);
        }
      } catch (error) {
        if (!isMounted) return;
        if (sessionEnded(error)) {
          clearSession();
        } else {
          // The API could not be reached or failed: start signed out, but keep the cookie and the
          // hint, so the next load (once the API answers) restores the session.
          inMemoryAccessToken = null;
          setStatus('unauthenticated');
        }
      }
    }

    void bootstrap();

    return () => {
      isMounted = false;
    };
  }, [clearSession, performSilentRefresh]);

  const login = async (credentials: { email: string; password: string }) => {
    // The response sets the refresh cookie; the body carries only the access token and the user.
    const response = await request<{ accessToken: string; expiresIn: number; user: User }>(
      '/api/v1/auth/login',
      { method: 'POST', body: credentials, auth: false, ...WITH_COOKIE },
    );

    inMemoryAccessToken = response.accessToken;
    storage((s) => s.setItem(SESSION_HINT_KEY, '1'));

    setUser(response.user);
    setStatus('authenticated');
    resetSessionExpiry();
    setSessionExpired(false);
  };

  const register = async (data: { email: string; password: string; name: string }) => {
    await request('/api/v1/auth/register', {
      method: 'POST',
      body: data,
      auth: false,
    });
  };

  const logout = async () => {
    try {
      // Revokes the token in the cookie and clears the cookie.
      await request('/api/v1/auth/logout', {
        method: 'POST',
        auth: inMemoryAccessToken ?? undefined,
        ...WITH_COOKIE,
      });
    } catch {
      // Ignore logout errors on network failure
    } finally {
      clearSession();
      try {
        broadcastChannelRef.current?.postMessage('LOGOUT');
      } catch {
        // Ignore broadcast errors
      }
    }
  };

  return (
    <AuthContext.Provider value={{ user, status, login, register, logout, sessionExpired }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
