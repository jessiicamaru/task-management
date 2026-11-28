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
  const { accessToken, refreshToken } = res.body as { accessToken: string; refreshToken: string };
  return { accessToken, refreshToken };
}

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
