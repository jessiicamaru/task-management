import { randomBytes } from 'node:crypto';

import type { Express } from 'express';
import request from 'supertest';

import { expectStatus } from './http.js';

export interface TestUser {
  id: string;
  email: string;
  name: string;
  password: string;
  accessToken: string;
  refreshToken: string;
}

export const DEFAULT_PASSWORD = 'correct horse battery staple';

/** A unique email per call, so tests never collide even within one schema. */
export function uniqueEmail(prefix = 'user'): string {
  return `${prefix}-${randomBytes(4).toString('hex')}@example.test`;
}

/**
 * A different client address for each registration. The register limiter (#140) allows 20 per
 * address per hour, and a test file registers far more users than that, each standing for a
 * different person. Behind one trusted proxy hop the API reads the caller from X-Forwarded-For.
 */
function distinctAddress(): string {
  const [a = 0, b = 0, c = 0] = randomBytes(3);
  return `10.${a}.${b}.${c}`;
}

/** Registers a user through the API and logs them in. */
export async function registerUser(
  app: Express,
  overrides: Partial<Pick<TestUser, 'email' | 'name' | 'password'>> = {},
): Promise<TestUser> {
  const email = overrides.email ?? uniqueEmail();
  const name = overrides.name ?? 'Test User';
  const password = overrides.password ?? DEFAULT_PASSWORD;

  const registered = expectStatus(
    await request(app)
      .post('/api/v1/auth/register')
      .set('X-Forwarded-For', distinctAddress())
      .send({ email, password, name }),
    201,
  );
  const session = await loginAs(app, { email, password });
  return {
    id: (registered.body as { user: { id: string } }).user.id,
    email,
    name,
    password,
    ...session,
  };
}

export async function loginAs(
  app: Express,
  { email, password }: { email: string; password: string },
): Promise<{ accessToken: string; refreshToken: string }> {
  const res = expectStatus(
    await request(app).post('/api/v1/auth/login').send({ email, password }),
    200,
  );
  const { accessToken } = res.body as { accessToken: string };
  return { accessToken, refreshToken: refreshCookieOf(res)! };
}

/** The tm_refresh cookie's value in a response's Set-Cookie, or undefined (#152). */
export function refreshCookieOf(res: request.Response): string | undefined {
  return setCookieOf(res)?.value;
}

/** The tm_refresh Set-Cookie line of a response, split into its value and attributes. */
export function setCookieOf(
  res: request.Response,
): { value: string; attributes: string[]; raw: string } | undefined {
  const header = res.headers['set-cookie'] as string[] | string | undefined;
  const lines = Array.isArray(header) ? header : header ? [header] : [];
  const raw = lines.find((l) => l.startsWith('tm_refresh='));
  if (!raw) return undefined;
  const [pair = '', ...attributes] = raw.split(';').map((p) => p.trim());
  return { value: decodeURIComponent(pair.slice('tm_refresh='.length)), attributes, raw };
}

/** A Cookie header carrying a refresh token, the way the browser sends it. */
export const refreshCookie = (token: string): string => `tm_refresh=${encodeURIComponent(token)}`;

/**
 * Supertest calls with the user's bearer token already set:
 * `await as(alice).post('/api/v1/projects').send({ name })`.
 */
export function authedRequest(app: Express, user: Pick<TestUser, 'accessToken'>) {
  const auth = (test: request.Test) => test.set('Authorization', `Bearer ${user.accessToken}`);
  return {
    get: (url: string) => auth(request(app).get(url)),
    post: (url: string) => auth(request(app).post(url)),
    patch: (url: string) => auth(request(app).patch(url)),
    delete: (url: string) => auth(request(app).delete(url)),
  };
}
