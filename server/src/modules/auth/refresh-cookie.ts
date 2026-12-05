import type { CookieOptions, NextFunction, Request, Response } from 'express';

import { parseTtlToSeconds } from './tokens.js';
import { config } from '../../config/index.js';
import { ForbiddenError } from '../../utils/errors.js';

/**
 * Where the refresh token lives (#152, ADR 0008): an HttpOnly cookie, never the response body or
 * localStorage, so script on the page (an XSS bug, a compromised dependency) cannot read it.
 *
 * - Path=/api/v1/auth: sent to login, refresh and logout only, not with every API call. (So no
 *   `__Host-` prefix, which requires Path=/.)
 * - SameSite=Strict: in production the browser reaches the API through the static site's own
 *   origin (render.yaml rewrites /api/*), so the cookie is first-party and a cross-site page can
 *   never make the browser send it. Locally, localhost:5173 and localhost:3000 are the same site.
 * - Secure in production. Not locally: the API is plain http there, and tests run over http.
 */
export const REFRESH_COOKIE = 'tm_refresh';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

function baseOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
  };
}

export function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE, token, {
    ...baseOptions(),
    maxAge: parseTtlToSeconds(config.jwt.refreshTtl) * 1000,
  });
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE, baseOptions());
}

/** The refresh token from the request's Cookie header, or undefined. Parsed by hand: one cookie. */
export function readRefreshCookie(req: Request): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1 || part.slice(0, eq).trim() !== REFRESH_COOKIE) continue;
    const value = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(value) || undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * CSRF defence for the routes the cookie authenticates (#152). SameSite=Strict already keeps a
 * cross-site page from sending the cookie; this is the second layer, for browsers or paths where
 * SameSite does not hold. A browser always sends Origin on a POST; when it names an origin that is
 * not in CORS_ORIGINS, the request is refused before it touches a token. A request without Origin
 * is not a browser's cross-site request (curl, the smoke test) and passes.
 */
export function requireAllowedOrigin(
  allowed: readonly string[] = config.http.corsOrigins,
): (req: Request, res: Response, next: NextFunction) => void {
  const origins = new Set(allowed);
  return (req, _res, next) => {
    const origin = req.headers.origin;
    if (origin !== undefined && !origins.has(origin)) {
      next(new ForbiddenError('Origin not allowed', 'origin_not_allowed'));
      return;
    }
    next();
  };
}
