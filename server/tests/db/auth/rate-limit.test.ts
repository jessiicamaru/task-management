import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import * as password from '../../../src/modules/auth/password.js';
import { testApp } from '../../helpers/app.js';
import { registerUser, uniqueEmail } from '../../helpers/auth.js';
import { expectStatus } from '../../helpers/http.js';

type PasswordModule = typeof password;

vi.mock('../../../src/modules/auth/password.js', async (importOriginal) => {
  const actual = await importOriginal<PasswordModule>();
  return { ...actual, verify: vi.fn(actual.verify), dummyVerify: vi.fn(actual.dummyVerify) };
});

/*
 * The auth limiter allows 10 failed attempts per IP per 15 minutes. Its store is module state, and
 * Vitest gives every test file a fresh module registry: this file's counts cannot leak into another
 * file's, whatever the order. Within the file, the order below is deliberate (successes first).
 */
const app = testApp();
const login = (email: string, pw: string) =>
  request(app).post('/api/v1/auth/login').send({ email, password: pw });

describe('auth rate limiting', () => {
  it('does not count successful logins', async () => {
    const user = await registerUser(app);

    for (let i = 0; i < 12; i += 1) expectStatus(await login(user.email, user.password), 200);
  });

  it('answers the 11th failed login with 429, before the password hasher runs', async () => {
    const ghost = uniqueEmail('ghost');
    for (let i = 0; i < 10; i += 1) expectStatus(await login(ghost, 'wrong password'), 401);
    vi.mocked(password.verify).mockClear();
    vi.mocked(password.dummyVerify).mockClear();

    const eleventh = expectStatus(await login(ghost, 'wrong password'), 429);

    expect(eleventh.body.error.code).toBe('rate_limited');
    expect(password.verify).not.toHaveBeenCalled();
    expect(password.dummyVerify).not.toHaveBeenCalled();
  });

  it('never limits the health probe', async () => {
    for (let i = 0; i < 30; i += 1) expectStatus(await request(app).get('/healthz'), 200);
  });
});
