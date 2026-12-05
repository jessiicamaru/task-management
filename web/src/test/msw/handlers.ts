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

/** The session hint the app keeps in localStorage (#152): not a credential. */
export const SESSION_HINT_KEY = 'tm_session';

/**
 * The browser's cookie jar, for the HttpOnly refresh cookie (#152). Script on the page never sees
 * the token; the browser attaches it to /api/v1/auth/* and stores the one a response sets. Handlers
 * play the browser with `cookieJar.sent(request)` and `cookieJar.set(token)`. Like a browser, the
 * jar takes part only when the request was made with `credentials: 'include'`: the API is another
 * origin locally, and without it the cookie would never be sent nor stored.
 */
export const cookieJar = {
  refresh: null as string | null,
  /** The token the browser would attach to this request, read when it is sent. */
  sent(request: Request): string | null {
    return request.credentials === 'include' ? this.refresh : null;
  },
  set(request: Request, token: string | null) {
    if (request.credentials === 'include') this.refresh = token;
  },
};

/**
 * A signed-in session for `user`: the hint in storage and a refresh cookie in the jar. At start-up
 * the app exchanges the cookie and loads /auth/me, the same path a real reload takes. Call before
 * rendering.
 */
export function signedInAs(user: User) {
  localStorage.setItem(SESSION_HINT_KEY, '1');
  cookieJar.refresh = 'rt_initial';
  let generation = 0;
  return [
    http.post(`${API}/auth/refresh`, ({ request }) => {
      if (!cookieJar.sent(request)) return apiError(401, 'invalid_token');
      generation += 1;
      cookieJar.set(request, `rt_${generation}`);
      return HttpResponse.json({ accessToken: `at_${generation}`, expiresIn: 900 });
    }),
    http.get(`${API}/auth/me`, () => HttpResponse.json({ user })),
  ];
}

/** GET handler answering `body` as JSON. */
export const getJson = (path: string, body: JsonBodyType) =>
  http.get(`${API}${path}`, () => HttpResponse.json(body));
