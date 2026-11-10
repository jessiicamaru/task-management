import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { config } from '../../../src/config/index.js';
import { JWT_AUDIENCE, JWT_ISSUER } from '../../../src/modules/auth/tokens.js';
import { testApp } from '../../helpers/app.js';
import { registerUser } from '../../helpers/auth.js';
import { expectStatus } from '../../helpers/http.js';

const app = testApp();
const me = (token: string) =>
  request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);

const sign = (sub: string, options: jwt.SignOptions = {}, secret = config.jwt.secret) =>
  jwt.sign({}, secret, {
    algorithm: 'HS256',
    subject: sub,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    jwtid: 'test-jti',
    expiresIn: 300,
    ...options,
  });

describe('access tokens', () => {
  it('carries exactly sub, iss, aud, jti, iat and exp', async () => {
    const user = await registerUser(app);

    const decoded = jwt.decode(user.accessToken, { complete: true });

    expect(decoded?.header).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(Object.keys(decoded?.payload as object).sort()).toEqual([
      'aud',
      'exp',
      'iat',
      'iss',
      'jti',
      'sub',
    ]);
    expect(decoded?.payload).toMatchObject({ sub: user.id, iss: JWT_ISSUER, aud: JWT_AUDIENCE });
    expectStatus(await me(user.accessToken), 200);
  });

  it('rejects a token signed with another secret: 401 invalid_token', async () => {
    const user = await registerUser(app);

    const res = expectStatus(
      await me(sign(user.id, {}, 'some-other-secret-of-sufficient-length')),
      401,
    );

    expect(res.body.error.code).toBe('invalid_token');
  });

  it('rejects an unsigned alg:none token', async () => {
    const user = await registerUser(app);
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(
      JSON.stringify({
        sub: user.id,
        iss: JWT_ISSUER,
        aud: JWT_AUDIENCE,
        iat: now,
        exp: now + 300,
      }),
    ).toString('base64url');

    const res = expectStatus(await me(`${header}.${payload}.`), 401);

    expect(res.body.error.code).toBe('invalid_token');
  });

  it('rejects a token for another audience', async () => {
    const user = await registerUser(app);

    const res = expectStatus(await me(sign(user.id, { audience: 'some-other-api' })), 401);

    expect(res.body.error.code).toBe('invalid_token');
  });

  it('answers an expired token with token_expired, distinguishable from invalid_token', async () => {
    const user = await registerUser(app);
    // Past the 30 s clock tolerance.
    const now = Math.floor(Date.now() / 1000);
    const expired = jwt.sign({ iat: now - 600, exp: now - 120 }, config.jwt.secret, {
      algorithm: 'HS256',
      subject: user.id,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      jwtid: 'x',
    });

    const res = expectStatus(await me(expired), 401);

    expect(res.body.error.code).toBe('token_expired');
  });
});
