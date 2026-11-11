import { hash as argonHash } from '@node-rs/argon2';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { config } from '../../../src/config/index.js';
import { query } from '../../../src/db/pool.js';
import { testApp } from '../../helpers/app.js';
import { loginAs, registerUser } from '../../helpers/auth.js';
import { expectError, expectStatus } from '../../helpers/http.js';

const app = testApp();

describe('auth edge cases', () => {
  it('upgrades a hash made with weaker parameters on the next successful login', async () => {
    const user = await registerUser(app);
    const weak = await argonHash(user.password, { memoryCost: 4096, timeCost: 1, parallelism: 1 });
    await query('UPDATE users SET password_hash = $1 WHERE id = $2', [weak, user.id]);

    await loginAs(app, user);

    const { rows } = await query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [user.id],
    );
    expect(rows[0]!.password_hash).not.toBe(weak);
    expect(rows[0]!.password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    // And the upgraded hash still verifies.
    await loginAs(app, user);
  });

  it('refuses a correctly signed access token that names no subject', async () => {
    const token = jwt.sign({}, config.jwt.secret, {
      algorithm: 'HS256',
      issuer: 'task-management',
      audience: 'task-management-api',
      expiresIn: 60,
    });

    expectError(
      await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`),
      401,
      'invalid_token',
    );
  });

  it('answers /me for a valid token', async () => {
    const user = await registerUser(app);

    const res = expectStatus(
      await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${user.accessToken}`),
      200,
    );
    expect(res.body.user.id).toBe(user.id);
  });
});
