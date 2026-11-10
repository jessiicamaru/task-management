import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as password from '../../../src/modules/auth/password.js';
import { testApp } from '../../helpers/app.js';
import { registerUser, uniqueEmail } from '../../helpers/auth.js';
import { expectStatus } from '../../helpers/http.js';

type PasswordModule = typeof password;

// Spy on the hasher while keeping its real behaviour.
vi.mock('../../../src/modules/auth/password.js', async (importOriginal) => {
  const actual = await importOriginal<PasswordModule>();
  return { ...actual, verify: vi.fn(actual.verify), dummyVerify: vi.fn(actual.dummyVerify) };
});

const app = testApp();
const login = (email: string, pw: string) =>
  request(app).post('/api/v1/auth/login').send({ email, password: pw });

// A block body: a function returned from beforeEach is run as a teardown hook.
beforeEach(() => {
  vi.mocked(password.dummyVerify).mockClear();
});

describe('POST /auth/login', () => {
  it('returns an access token, a refresh token and the user', async () => {
    const user = await registerUser(app);

    const res = expectStatus(await login(user.email, user.password), 200);

    expect(res.body).toEqual({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      expiresIn: expect.any(Number),
      user: expect.objectContaining({ id: user.id, email: user.email }),
    });
  });

  it('answers a wrong password and an unknown email identically: 401 invalid_credentials', async () => {
    const user = await registerUser(app);

    const wrong = expectStatus(await login(user.email, 'not the password'), 401);
    const unknown = expectStatus(await login(uniqueEmail('ghost'), 'not the password'), 401);

    expect(wrong.body.error.code).toBe('invalid_credentials');
    expect(unknown.body.error.code).toBe('invalid_credentials');
    expect(unknown.body.error.message).toBe(wrong.body.error.message);
  });

  /*
   * Timing: the issue asks for ≥50 samples per path with means within 20%. That is not possible
   * here — the auth limiter (#24) answers 429 after 10 failed attempts — and a strict timing test on
   * shared CI runners is a flaky test. Instead this asserts the mechanism that equalises timing: an
   * unknown email still pays for one argon2 verification (dummyVerify), so it costs what a wrong
   * password costs.
   */
  it('spends a password verification on an unknown email too (no timing oracle)', async () => {
    expectStatus(await login(uniqueEmail('ghost'), 'whatever password'), 401);

    expect(password.dummyVerify).toHaveBeenCalledTimes(1);
  });
});
