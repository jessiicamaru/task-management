import { describe, expect, it } from 'vitest';

import { testApp } from '../../helpers/app.js';
import { authedRequest, registerUser } from '../../helpers/auth.js';
import { count, withFailingWrite } from '../../helpers/db.js';
import { addMember, makeProject, makeTask } from '../../helpers/factories.js';
import { expectError, expectStatus } from '../../helpers/http.js';

const app = testApp();

describe('projects', () => {
  it('creates the project and its owner membership together, or neither', async () => {
    const alice = await registerUser(app);
    const name = `Atomic ${alice.id}`;

    await withFailingWrite('project_members', 'INSERT', `NEW.user_id = '${alice.id}'`, async () => {
      expectStatus(await authedRequest(app, alice).post('/api/v1/projects').send({ name }), 500);
    });

    expect(await count('SELECT count(*) FROM projects WHERE name = $1', [name])).toBe(0);
  });

  it('answers create with the project, the caller as owner, and a Location', async () => {
    const alice = await registerUser(app);

    const res = expectStatus(
      await authedRequest(app, alice).post('/api/v1/projects').send({ name: 'Mine' }),
      201,
    );

    expect(res.body.project).toMatchObject({ name: 'Mine', ownerId: alice.id, role: 'owner' });
    expect(res.headers.location).toBe(`/api/v1/projects/${res.body.project.id}`);
  });

  it('accepts a null description on create, as on update (what the web client sends)', async () => {
    const alice = await registerUser(app);

    const res = expectStatus(
      await authedRequest(app, alice)
        .post('/api/v1/projects')
        .send({ name: 'No description', description: null }),
      201,
    );

    expect(res.body.project.description).toBeNull();
  });

  it("never lists another user's project", async () => {
    const [alice, bob] = await Promise.all([registerUser(app), registerUser(app)]);
    const mine = await makeProject(app, alice);
    const theirs = await makeProject(app, bob);

    const res = expectStatus(await authedRequest(app, alice).get('/api/v1/projects'), 200);
    const ids = (res.body.data as { id: string }[]).map((p) => p.id);

    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(theirs.id);
  });

  it('pages through the project list without skipping or repeating', async () => {
    const alice = await registerUser(app);
    const created = [];
    for (let i = 0; i < 7; i += 1) created.push((await makeProject(app, alice)).id);

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const url: string = `/api/v1/projects?limit=3${cursor ? `&cursor=${cursor}` : ''}`;
      const res = expectStatus(await authedRequest(app, alice).get(url), 200);
      seen.push(...(res.body.data as { id: string }[]).map((p) => p.id));
      cursor = res.body.pagination.nextCursor as string | null;
    } while (cursor);

    expect(seen.sort()).toEqual(created.sort());
  });

  it('refuses ownerId in a PATCH body with 422 naming the field', async () => {
    const [alice, bob] = await Promise.all([registerUser(app), registerUser(app)]);
    const project = await makeProject(app, alice);

    const res = expectError(
      await authedRequest(app, alice)
        .patch(`/api/v1/projects/${project.id}`)
        .send({ name: 'x', ownerId: bob.id }),
      422,
      'validation_failed',
    );

    expect(JSON.stringify(res.body.error.details)).toContain('ownerId');
    const after = expectStatus(
      await authedRequest(app, alice).get(`/api/v1/projects/${project.id}`),
      200,
    );
    expect(after.body.project.ownerId).toBe(alice.id);
  });

  it('deletes the tasks, comments and memberships with the project', async () => {
    const [alice, bob] = await Promise.all([registerUser(app), registerUser(app)]);
    const project = await makeProject(app, alice);
    await addMember(app, alice, project, bob, 'member');
    const task = await makeTask(app, alice, project);
    expectStatus(
      await authedRequest(app, bob).post(`/api/v1/tasks/${task.id}/comments`).send({ body: 'hi' }),
      201,
    );

    expectStatus(await authedRequest(app, alice).delete(`/api/v1/projects/${project.id}`), 204);

    expect(await count('SELECT count(*) FROM tasks WHERE project_id = $1', [project.id])).toBe(0);
    expect(
      await count('SELECT count(*) FROM project_members WHERE project_id = $1', [project.id]),
    ).toBe(0);
    expect(await count('SELECT count(*) FROM task_comments WHERE task_id = $1', [task.id])).toBe(0);
    expectError(await authedRequest(app, bob).get(`/api/v1/tasks/${task.id}`), 404, 'not_found');
  });

  it('answers a project that does not exist exactly like one the caller cannot see', async () => {
    const [alice, bob] = await Promise.all([registerUser(app), registerUser(app)]);
    const hidden = await makeProject(app, bob);

    const missing = expectStatus(
      await authedRequest(app, alice).get('/api/v1/projects/00000000-0000-4000-8000-000000000000'),
      404,
    );
    const forbidden = expectStatus(
      await authedRequest(app, alice).get(`/api/v1/projects/${hidden.id}`),
      404,
    );

    expect(forbidden.body.error.code).toBe(missing.body.error.code);
    expect(forbidden.body.error.message).toBe(missing.body.error.message);
  });
});
