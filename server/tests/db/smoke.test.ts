import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { query } from '../../src/db/pool.js';
import { testApp } from '../helpers/app.js';
import { authedRequest, registerUser } from '../helpers/auth.js';
import { makeProject, makeTask } from '../helpers/factories.js';
import { expectStatus } from '../helpers/http.js';

const app = testApp();

describe('database harness: smoke', () => {
  it('serves /healthz through Supertest, with no port bound', async () => {
    expectStatus(await request(app).get('/healthz'), 200);
  });

  it('is ready against the real database', async () => {
    const res = expectStatus(await request(app).get('/readyz'), 200);
    expect(res.body).toMatchObject({ status: 'ready', checks: { database: 'ok' } });
  });

  it('runs in its own schema', async () => {
    const { rows } = await query<{ schema: string }>('SELECT current_schema() AS schema');
    expect(rows[0]?.schema).toBe(process.env.TEST_SCHEMA);
    expect(rows[0]?.schema).toMatch(/^test_[0-9a-f]{12}$/);
  });

  it('round-trips real SQL through the API: register, project, task, comment count', async () => {
    const alice = await registerUser(app);
    const project = await makeProject(app, alice);
    const task = await makeTask(app, alice, project, { priority: 'high' });

    expectStatus(
      await authedRequest(app, alice)
        .post(`/api/v1/tasks/${task.id}/comments`)
        .send({ body: 'Hi' }),
      201,
    );
    const list = expectStatus(
      await authedRequest(app, alice).get(`/api/v1/projects/${project.id}/tasks?includeTotal=true`),
      200,
    );

    expect(list.body.pagination.total).toBe(1);
    expect(list.body.data[0]).toMatchObject({ id: task.id, priority: 'high', commentCount: 1 });
  });
});
