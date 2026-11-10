import { beforeAll, describe, expect, it } from 'vitest';

import { testApp } from '../../helpers/app.js';
import { authedRequest, registerUser, type TestUser } from '../../helpers/auth.js';
import { addMember, makeProject, makeTask, type TestProject } from '../../helpers/factories.js';
import { expectError, expectStatus } from '../../helpers/http.js';

const app = testApp();
let alice: TestUser;
let bob: TestUser;
let outsider: TestUser;
let project: TestProject;

beforeAll(async () => {
  [alice, bob, outsider] = await Promise.all([
    registerUser(app, { name: 'Alice' }),
    registerUser(app, { name: 'Bob' }),
    registerUser(app, { name: 'Outsider' }),
  ]);
  project = await makeProject(app, alice);
  await addMember(app, alice, project, bob, 'member');
});

const as = (user: TestUser) => authedRequest(app, user);

describe('tasks: create, read, update, delete', () => {
  it('creates with defaults, reads back, updates and deletes', async () => {
    const created = expectStatus(
      await as(bob)
        .post(`/api/v1/projects/${project.id}/tasks`)
        .send({ title: '  Write the tests  ', assigneeId: alice.id }),
      201,
    ).body.task;
    expect(created).toEqual({
      id: expect.any(String),
      projectId: project.id,
      title: 'Write the tests',
      description: null,
      status: 'todo',
      priority: 'medium',
      dueDate: null,
      completedAt: null,
      assignee: { id: alice.id, name: 'Alice' },
      createdBy: { id: bob.id, name: 'Bob' },
      commentCount: 0,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });

    const read = expectStatus(await as(alice).get(`/api/v1/tasks/${created.id}`), 200).body.task;
    expect(read).toEqual(created);

    const updated = expectStatus(
      await as(alice)
        .patch(`/api/v1/tasks/${created.id}`)
        .send({ priority: 'urgent', description: 'Now with words' }),
      200,
    ).body.task;
    expect(updated).toMatchObject({
      priority: 'urgent',
      description: 'Now with words',
      title: 'Write the tests',
    });

    expectStatus(await as(alice).delete(`/api/v1/tasks/${created.id}`), 204);
    expectError(await as(alice).get(`/api/v1/tasks/${created.id}`), 404, 'not_found');
  });

  it('answers 404 on every id-addressed route for a task in a project the caller is not in', async () => {
    const theirs = await makeProject(app, outsider);
    const task = await makeTask(app, outsider, theirs);
    const url = `/api/v1/tasks/${task.id}`;

    const calls = [
      as(alice).get(url),
      as(alice).patch(url).send({ title: 'mine now' }),
      as(alice).patch(`${url}/status`).send({ status: 'done' }),
      as(alice).patch(`${url}/assignee`).send({ assigneeId: alice.id }),
      as(alice).delete(url),
      as(alice).get(`${url}/comments`),
      as(alice).post(`${url}/comments`).send({ body: 'hello' }),
    ];
    for (const res of await Promise.all(calls)) expectError(res, 404, 'not_found');

    // And nothing changed.
    const after = expectStatus(await as(outsider).get(url), 200).body.task;
    expect(after).toMatchObject({
      title: task.title,
      status: 'todo',
      assignee: null,
      commentCount: 0,
    });
  });

  it.each(['createdBy', 'projectId', 'id', 'completedAt', 'commentCount'])(
    'refuses %s in a PATCH body with 422',
    async (field) => {
      const task = await makeTask(app, alice, project);

      const res = expectError(
        await as(alice)
          .patch(`/api/v1/tasks/${task.id}`)
          .send({ [field]: bob.id }),
        422,
        'validation_failed',
      );
      expect(JSON.stringify(res.body.error.details)).toContain(field);
    },
  );

  it('refuses an assignee who is not a member, on every route that assigns', async () => {
    const task = await makeTask(app, alice, project);

    const results = await Promise.all([
      as(alice)
        .post(`/api/v1/projects/${project.id}/tasks`)
        .send({ title: 't', assigneeId: outsider.id }),
      as(alice).patch(`/api/v1/tasks/${task.id}`).send({ assigneeId: outsider.id }),
      as(alice).patch(`/api/v1/tasks/${task.id}/assignee`).send({ assigneeId: outsider.id }),
    ]);

    for (const res of results) expectError(res, 422, 'assignee_not_a_member');
  });

  it('assigns, then unassigns with null', async () => {
    const task = await makeTask(app, alice, project);
    const assign = (assigneeId: string | null) =>
      as(alice).patch(`/api/v1/tasks/${task.id}/assignee`).send({ assigneeId });

    expect(expectStatus(await assign(bob.id), 200).body.task.assignee).toEqual({
      id: bob.id,
      name: 'Bob',
    });
    expect(expectStatus(await assign(null), 200).body.task.assignee).toBeNull();
  });

  it('treats dueDate: null as "clear it" and an absent dueDate as "leave it"', async () => {
    const due = '2030-01-15T09:00:00.000Z';
    const task = await makeTask(app, alice, project, { dueDate: due });
    const patch = (body: Record<string, unknown>) =>
      as(alice).patch(`/api/v1/tasks/${task.id}`).send(body);

    const untouched = expectStatus(await patch({ title: 'Renamed' }), 200).body.task;
    expect(new Date(untouched.dueDate as string).toISOString()).toBe(due);

    const cleared = expectStatus(await patch({ dueDate: null }), 200).body.task;
    expect(cleared.dueDate).toBeNull();
  });

  it('refuses an empty title and an unknown priority', async () => {
    const task = await makeTask(app, alice, project);

    expectError(
      await as(alice).patch(`/api/v1/tasks/${task.id}`).send({ title: '   ' }),
      422,
      'validation_failed',
    );
    expectError(
      await as(alice).patch(`/api/v1/tasks/${task.id}`).send({ priority: 'critical' }),
      422,
      'validation_failed',
    );
  });
});
