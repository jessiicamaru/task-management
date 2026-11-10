import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { query } from '../../../src/db/pool.js';
import { testApp } from '../../helpers/app.js';
import { authedRequest, registerUser } from '../../helpers/auth.js';
import { expectStatus } from '../../helpers/http.js';

const app = testApp();

describe('authorization plumbing', () => {
  it('takes the acting user from the token, never from the request', async () => {
    const alice = await registerUser(app);
    const mallory = await registerUser(app);

    // A userId in the query or a header is ignored…
    const me = expectStatus(
      await authedRequest(app, mallory)
        .get(`/api/v1/auth/me?userId=${alice.id}`)
        .set('x-user-id', alice.id),
      200,
    );
    expect(me.body.user.id).toBe(mallory.id);

    // …and one in a body is refused outright (strict bodies, #25), not silently honoured.
    const created = expectStatus(
      await authedRequest(app, mallory)
        .post('/api/v1/projects')
        .send({ name: 'X', ownerId: alice.id }),
      422,
    );
    expect(created.body.error.details).toContainEqual(
      expect.objectContaining({ path: 'body.ownerId', code: 'unrecognized_keys' }),
    );
  });

  it('answers 401, not 500, for a valid token whose user no longer exists', async () => {
    const user = await registerUser(app);
    await query('DELETE FROM users WHERE id = $1', [user.id]);

    const res = expectStatus(
      await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${user.accessToken}`),
      401,
    );
    expect(res.body.error.code).toBe('invalid_token');
    const projects = await authedRequest(app, user).get('/api/v1/projects');
    expect(projects.status).toBeLessThan(500);
  });
});
