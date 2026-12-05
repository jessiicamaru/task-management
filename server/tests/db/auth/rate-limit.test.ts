import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import * as password from '../../../src/modules/auth/password.js';
import { testApp } from '../../helpers/app.js';
import { refreshCookie, registerUser, uniqueEmail } from '../../helpers/auth.js';
import { expectError, expectStatus } from '../../helpers/http.js';

type PasswordModule = typeof password;

vi.mock('../../../src/modules/auth/password.js', async (importOriginal) => {
  const actual = await importOriginal<PasswordModule>();
  return { ...actual, verify: vi.fn(actual.verify), dummyVerify: vi.fn(actual.dummyVerify) };
});

/*
 * The login limiters allow 10 failed attempts per account and address, and 50 per address, per 15
 * minutes (#140). Their stores are module state, and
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

/*
 * #140: one limiter per endpoint. Each test speaks from its own address (X-Forwarded-For, behind
 * the one trusted proxy hop) so the buckets of one test cannot affect another's.
 */
describe('separate auth limits', () => {
  const from = (address: string) => ({
    login: (email: string, pw: string) =>
      request(app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', address)
        .send({ email, password: pw }),
    refresh: (refreshToken: string) =>
      request(app)
        .post('/api/v1/auth/refresh')
        .set('X-Forwarded-For', address)
        .set('Cookie', refreshCookie(refreshToken)),
    register: () =>
      request(app)
        .post('/api/v1/auth/register')
        .set('X-Forwarded-For', address)
        .send({ email: uniqueEmail('reg'), password: 'correct horse battery staple', name: 'R' }),
  });

  it('limits one account without locking out the rest of a shared address', async () => {
    const [alice, bob] = await Promise.all([registerUser(app), registerUser(app)]);
    const office = from('198.51.100.20');

    for (let i = 0; i < 10; i += 1) {
      expectStatus(await office.login(alice.email, 'wrong password'), 401);
    }

    expectError(await office.login(alice.email, alice.password), 429, 'rate_limited');
    // A colleague behind the same NAT still signs in.
    expectStatus(await office.login(bob.email, bob.password), 200);
  });

  it('counts a login without an email against the address, and still answers 422', async () => {
    const client = from('198.51.100.24');

    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.24')
      .send({ password: 'no email given' });

    expectError(res, 422, 'validation_failed');
    // The account limiter keyed it by address and an empty email; a real account is unaffected.
    const user = await registerUser(app);
    expectStatus(await client.login(user.email, user.password), 200);
  });

  it('stops one address spraying many accounts after 50 failures', async () => {
    const sprayer = from('198.51.100.21');

    for (let i = 0; i < 50; i += 1) {
      expectStatus(await sprayer.login(uniqueEmail('spray'), 'wrong password'), 401);
    }

    expectError(await sprayer.login(uniqueEmail('spray'), 'wrong password'), 429, 'rate_limited');
  });

  it('does not spend the login budget on failed refreshes', async () => {
    const user = await registerUser(app);
    const client = from('198.51.100.22');

    for (let i = 0; i < 20; i += 1) expectStatus(await client.refresh('not-a-token'), 401);

    expectStatus(await client.login(user.email, user.password), 200);
  });

  it('allows 20 registrations per address per hour', async () => {
    const signups = from('198.51.100.23');

    for (let i = 0; i < 20; i += 1) expectStatus(await signups.register(), 201);

    expectError(await signups.register(), 429, 'rate_limited');
  });
});
