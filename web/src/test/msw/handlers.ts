import { http, HttpResponse, type JsonBodyType } from 'msw';

import type { User } from '../../lib/api-types';

/** The API origin the client is configured with in tests (vite.config.ts → test.env). */
export const API = 'http://localhost:3000/api/v1';

let requestCounter = 0;

/** An error in the API's envelope (#7), with the matching x-request-id header. */
export function apiError(
  status: number,
  code: string,
  message = code,
  {
    details = [],
    headers = {},
  }: { details?: { path: string; message: string }[]; headers?: Record<string, string> } = {},
) {
  const requestId = `req_msw_${++requestCounter}`;
  return HttpResponse.json(
    { error: { code, message, details, requestId } },
    { status, headers: { 'x-request-id': requestId, ...headers } },
  );
}

export const REFRESH_TOKEN_KEY = 'tm_refresh_token';

/**
 * A signed-in session for `user`: the app finds a refresh token in storage at start-up, exchanges
 * it, and loads /auth/me — the same path a real reload takes. Call before rendering.
 */
export function signedInAs(user: User) {
  localStorage.setItem(REFRESH_TOKEN_KEY, 'rt_initial');
  let generation = 0;
  return [
    http.post(`${API}/auth/refresh`, () => {
      generation += 1;
      return HttpResponse.json({
        accessToken: `at_${generation}`,
        refreshToken: `rt_${generation}`,
        expiresIn: 900,
      });
    }),
    http.get(`${API}/auth/me`, () => HttpResponse.json({ user })),
  ];
}

/** GET handler answering `body` as JSON. */
export const getJson = (path: string, body: JsonBodyType) =>
  http.get(`${API}${path}`, () => HttpResponse.json(body));
