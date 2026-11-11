import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { query } from '../../../src/db/pool.js';
import { testApp } from '../../helpers/app.js';
import { DEFAULT_PASSWORD, uniqueEmail } from '../../helpers/auth.js';
import { withFailingWrite } from '../../helpers/db.js';
import { expectError, expectStatus } from '../../helpers/http.js';

const app = testApp();
const register = (body: Record<string, unknown>) =>
  request(app).post('/api/v1/auth/register').send(body);

describe('POST /auth/register', () => {
  it('creates the user and answers with the public profile only', async () => {
    const email = uniqueEmail('reg');
    const res = expectStatus(
      await register({ email, password: DEFAULT_PASSWORD, name: 'Ada' }),
      201,
    );

    expect(res.body).toEqual({
      user: { id: expect.any(String), email, name: 'Ada', createdAt: expect.any(String) },
    });
    expect(res.headers.location).toBe(`/api/v1/users/${res.body.user.id}`);
    // Nothing hash-shaped anywhere in the response.
    expect(res.text).not.toMatch(/password|hash|\$argon2/i);
  });

  it('stores an argon2id hash, never the plaintext', async () => {
    const email = uniqueEmail('hash');
    expectStatus(await register({ email, password: DEFAULT_PASSWORD, name: 'Ada' }), 201);

    const { rows } = await query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE email = $1',
      [email],
    );
    expect(rows[0]?.password_hash).toMatch(/^\$argon2id\$/);
    expect(rows[0]?.password_hash).not.toContain(DEFAULT_PASSWORD);
  });

  it('refuses a duplicate email with 409, whatever its case', async () => {
    const email = uniqueEmail('dup');
    expectStatus(await register({ email, password: DEFAULT_PASSWORD, name: 'Ada' }), 201);

    const same = await register({ email, password: DEFAULT_PASSWORD, name: 'Other' });
    const upper = await register({
      email: email.toUpperCase(),
      password: DEFAULT_PASSWORD,
      name: 'Other',
    });

    for (const res of [same, upper]) {
      expectStatus(res, 409);
      expect(res.body.error.code).toBe('email_already_registered');
    }
  });

  it('refuses a weak password with 422 and field details', async () => {
    const res = expectStatus(
      await register({ email: uniqueEmail(), password: 'short', name: 'A' }),
      422,
    );

    expect(res.body.error.code).toBe('validation_failed');
    expect(res.body.error.details).toContainEqual(
      expect.objectContaining({ path: 'body.password' }),
    );
  });

  it('answers a database failure with 500, not a misleading 409', async () => {
    const email = uniqueEmail('dbfail');

    await withFailingWrite('users', 'INSERT', `NEW.email = '${email}'`, async () => {
      expectError(
        await register({ email, password: DEFAULT_PASSWORD, name: 'Ada' }),
        500,
        'internal_error',
      );
    });
  });
});
