import request from 'supertest';
import { describe, it } from 'vitest';

import { testApp } from '../../helpers/app.js';
import { registerUser } from '../../helpers/auth.js';
import { expectStatus } from '../../helpers/http.js';

const app = testApp();
const logout = (refreshToken: string) =>
  request(app).post('/api/v1/auth/logout').send({ refreshToken });

describe('POST /auth/logout', () => {
  it('revokes the refresh token, which then fails to refresh', async () => {
    const user = await registerUser(app);

    expectStatus(await logout(user.refreshToken), 204);

    expectStatus(
      await request(app).post('/api/v1/auth/refresh').send({ refreshToken: user.refreshToken }),
      401,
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
