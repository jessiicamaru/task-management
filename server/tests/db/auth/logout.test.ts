import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { testApp } from '../../helpers/app.js';
import { refreshCookie, registerUser, setCookieOf } from '../../helpers/auth.js';
import { expectStatus } from '../../helpers/http.js';

const app = testApp();
const logout = (refreshToken: string) =>
  request(app).post('/api/v1/auth/logout').set('Cookie', refreshCookie(refreshToken));

describe('POST /auth/logout', () => {
  it('revokes the refresh token, which then fails to refresh', async () => {
    const user = await registerUser(app);

    expectStatus(await logout(user.refreshToken), 204);

    expectStatus(
      await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie(user.refreshToken)),
      401,
    );
  });

  it('clears the cookie', async () => {
    const user = await registerUser(app);

    const cleared = setCookieOf(expectStatus(await logout(user.refreshToken), 204));

    expect(cleared?.value).toBe('');
    expect(cleared?.attributes).toEqual(expect.arrayContaining(['Path=/api/v1/auth', 'HttpOnly']));
    expect(cleared?.raw).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it('answers 204 without a cookie: there is nothing to revoke', async () => {
    expectStatus(await request(app).post('/api/v1/auth/logout'), 204);
  });

  it('refuses a request from an origin not in CORS_ORIGINS, and revokes nothing', async () => {
    const user = await registerUser(app);

    const res = expectStatus(
      await logout(user.refreshToken).set('Origin', 'https://evil.example'),
      403,
    );

    expect(res.body.error.code).toBe('origin_not_allowed');
    expectStatus(
      await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', refreshCookie(user.refreshToken)),
      200,
    );
  });

  it('is idempotent: logging out twice answers 204 both times', async () => {
    const user = await registerUser(app);

    expectStatus(await logout(user.refreshToken), 204);
    expectStatus(await logout(user.refreshToken), 204);
  });

  /*
   * Documented behaviour (#22, OpenAPI): logout does not invalidate the access token, which stays
   * valid until it expires. Asserted so that changing it is a deliberate decision.
   */
  it('leaves the access token valid until it expires', async () => {
    const user = await registerUser(app);

    expectStatus(await logout(user.refreshToken), 204);

    expectStatus(
      await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${user.accessToken}`),
      200,
    );
  });
});
