import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { query } from '../../../src/db/pool.js';
import { hashToken } from '../../../src/modules/auth/tokens.js';
import { testApp } from '../../helpers/app.js';
import {
  loginAs,
  refreshCookie,
  refreshCookieOf,
  registerUser,
  setCookieOf,
} from '../../helpers/auth.js';
import { expectStatus } from '../../helpers/http.js';

const app = testApp();
const refresh = (refreshToken: string) =>
  request(app).post('/api/v1/auth/refresh').set('Cookie', refreshCookie(refreshToken));

interface Row {
  id: string;
  family_id: string;
  revoked_at: Date | null;
  replaced_by: string | null;
}
const row = async (raw: string) =>
  (
    await query<Row>(
      'SELECT id, family_id, revoked_at, replaced_by FROM refresh_tokens WHERE token_hash = $1',
      [hashToken(raw)],
    )
  ).rows[0];

describe('POST /auth/refresh', () => {
  it('rotates: a new pair, and the old row revoked with replaced_by pointing at the new one', async () => {
    const user = await registerUser(app);

    const res = expectStatus(await refresh(user.refreshToken), 200);

    expect(res.body).toEqual({
      accessToken: expect.any(String),
      expiresIn: expect.any(Number),
    });
    const rotated = refreshCookieOf(res)!;
    expect(rotated).not.toBe(user.refreshToken);
    expect(setCookieOf(res)?.attributes).toEqual(
      expect.arrayContaining(['HttpOnly', 'SameSite=Strict', 'Path=/api/v1/auth']),
    );
    const old = await row(user.refreshToken);
    const fresh = await row(rotated);
    expect(old?.revoked_at).not.toBeNull();
    expect(old?.replaced_by).toBe(fresh?.id);
    expect(fresh?.family_id).toBe(old?.family_id);
  });

  it('treats a replayed token as theft: 401, and the whole family stops working', async () => {
    const user = await registerUser(app);
    const rotated = refreshCookieOf(expectStatus(await refresh(user.refreshToken), 200))!;

    const replay = expectStatus(await refresh(user.refreshToken), 401);
    expect(replay.body.error.code).toBe('invalid_token');
    // The browser is told to drop the spent cookie.
    expect(setCookieOf(replay)?.value).toBe('');

    // The legitimate successor from the same family is now revoked too.
    expectStatus(await refresh(rotated), 401);
    expect((await row(rotated))?.revoked_at).not.toBeNull();
  });

  it('leaves other login sessions (other families) alone after a replay', async () => {
    const user = await registerUser(app);
    const otherDevice = await loginAs(app, user);
    expectStatus(await refresh(user.refreshToken), 200);

    expectStatus(await refresh(user.refreshToken), 401);

    expectStatus(await refresh(otherDevice.refreshToken), 200);
  });

  it('answers an expired refresh token with 401 token_expired', async () => {
    const user = await registerUser(app);
    await query(
      "UPDATE refresh_tokens SET expires_at = now() - interval '1 minute' WHERE token_hash = $1",
      [hashToken(user.refreshToken)],
    );

    const res = expectStatus(await refresh(user.refreshToken), 401);

    expect(res.body.error.code).toBe('token_expired');
  });

  it('answers a request without the cookie with 401 invalid_token', async () => {
    const res = expectStatus(await request(app).post('/api/v1/auth/refresh'), 401);

    expect(res.body.error.code).toBe('invalid_token');
  });

  it('ignores a refresh token sent in the body: only the cookie counts', async () => {
    const user = await registerUser(app);

    expectStatus(
      await request(app).post('/api/v1/auth/refresh').send({ refreshToken: user.refreshToken }),
      401,
    );
  });

  it('refuses a request from an origin not in CORS_ORIGINS before reading the token', async () => {
    const user = await registerUser(app);

    const res = expectStatus(
      await refresh(user.refreshToken).set('Origin', 'https://evil.example'),
      403,
    );
    expect(res.body.error.code).toBe('origin_not_allowed');

    // Not spent: the real client can still use it.
    expectStatus(await refresh(user.refreshToken), 200);
  });

  it('accepts a request from an allowed origin', async () => {
    const user = await registerUser(app);

    expectStatus(await refresh(user.refreshToken).set('Origin', 'http://localhost:5173'), 200);
  });

  it('answers an unknown token with 401 in the same shape as a replay', async () => {
    const res = expectStatus(await refresh('not-a-token-anyone-issued'), 401);

    expect(res.body.error).toEqual({
      code: 'invalid_token',
      message: expect.any(String),
      details: [],
      requestId: expect.any(String),
    });
  });
});
