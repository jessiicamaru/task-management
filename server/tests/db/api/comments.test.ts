import { beforeAll, describe, expect, it } from 'vitest';

import { testApp } from '../../helpers/app.js';
import { authedRequest, registerUser, type TestUser } from '../../helpers/auth.js';
import {
  addMember,
  makeProject,
  makeTask,
  type TestProject,
  type TestTask,
} from '../../helpers/factories.js';
import { expectError, expectStatus } from '../../helpers/http.js';

const app = testApp();
let owner: TestUser;
let admin: TestUser;
let author: TestUser;
let other: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let task: TestTask;
let project: TestProject;

beforeAll(async () => {
  [owner, admin, author, other, viewer, outsider] = await Promise.all([
    registerUser(app, { name: 'Owner' }),
    registerUser(app, { name: 'Admin' }),
    registerUser(app, { name: 'Author' }),
    registerUser(app, { name: 'Other' }),
    registerUser(app, { name: 'Viewer' }),
    registerUser(app, { name: 'Outsider' }),
  ]);
  project = await makeProject(app, owner);
  await addMember(app, owner, project, admin, 'admin');
  await addMember(app, owner, project, author, 'member');
  await addMember(app, owner, project, other, 'member');
  await addMember(app, owner, project, viewer, 'viewer');
  task = await makeTask(app, owner, project);
});

const as = (user: TestUser) => authedRequest(app, user);

async function comment(by: TestUser = author, body = 'A thought') {
  return expectStatus(await as(by).post(`/api/v1/tasks/${task.id}/comments`).send({ body }), 201)
    .body.comment as { id: string; body: string; editedAt: string | null };
}

describe('comments', () => {
  it('posts, lists, edits (marking editedAt) and deletes', async () => {
    const created = await comment(author, '  first!  ');
    expect(created).toMatchObject({
      body: 'first!',
      author: { id: author.id, name: 'Author' },
      editedAt: null,
    });

    const listed = expectStatus(await as(viewer).get(`/api/v1/tasks/${task.id}/comments`), 200).body
      .data as {
      id: string;
    }[];
    expect(listed.map((c) => c.id)).toContain(created.id);

    const edited = expectStatus(
      await as(author).patch(`/api/v1/comments/${created.id}`).send({ body: 'second thoughts' }),
      200,
    ).body.comment;
    expect(edited).toMatchObject({ body: 'second thoughts', editedAt: expect.any(String) });

    expectStatus(await as(author).delete(`/api/v1/comments/${created.id}`), 204);
  });

  it.each([
    ['another member', () => other],
    ['an admin', () => admin],
    ['the owner', () => owner],
  ])("does not let %s edit someone else's comment", async (_who, who) => {
    const c = await comment();

    expectError(
      await as(who()).patch(`/api/v1/comments/${c.id}`).send({ body: 'rewritten' }),
      403,
      'forbidden',
    );
  });

  it('lets an admin delete a comment they cannot edit', async () => {
    const c = await comment();

    expectStatus(await as(admin).delete(`/api/v1/comments/${c.id}`), 204);
  });

  it('does not let another member delete it', async () => {
    const c = await comment();

    expectError(await as(other).delete(`/api/v1/comments/${c.id}`), 403, 'forbidden');
  });

  it('does not let a member demoted to viewer edit their comment, but lets them delete it', async () => {
    const demoted = await registerUser(app, { name: 'Demoted' });
    await addMember(app, owner, project, demoted, 'member');
    const c = await comment(demoted, 'written while a member');
    expectStatus(
      await as(owner)
        .patch(`/api/v1/projects/${project.id}/members/${demoted.id}`)
        .send({ role: 'viewer' }),
      200,
    );

    expectError(
      await as(demoted).patch(`/api/v1/comments/${c.id}`).send({ body: 'edited as a viewer' }),
      403,
      'forbidden',
    );
    expectStatus(await as(demoted).delete(`/api/v1/comments/${c.id}`), 204);
  });

  it('does not let a viewer comment', async () => {
    expectError(
      await as(viewer).post(`/api/v1/tasks/${task.id}/comments`).send({ body: 'hi' }),
      403,
      'forbidden',
    );
  });

  it('answers a non-member with 404 on every comment route', async () => {
    const c = await comment();

    for (const res of await Promise.all([
      as(outsider).get(`/api/v1/tasks/${task.id}/comments`),
      as(outsider).post(`/api/v1/tasks/${task.id}/comments`).send({ body: 'hi' }),
      as(outsider).patch(`/api/v1/comments/${c.id}`).send({ body: 'hi' }),
      as(outsider).delete(`/api/v1/comments/${c.id}`),
    ])) {
      expectError(res, 404, 'not_found');
    }
  });

  it.each([
    ['5001 characters', 'x'.repeat(5001)],
    ['only whitespace', '   \n\t '],
    ['empty', ''],
  ])(
    'refuses a body that is %s with 422 from the schema, not 500 from the database',
    async (_what, body) => {
      expectError(
        await as(author).post(`/api/v1/tasks/${task.id}/comments`).send({ body }),
        422,
        'validation_failed',
      );
    },
  );

  it('accepts exactly 5000 characters', async () => {
    const c = await comment(author, 'y'.repeat(5000));

    expect(c.body).toHaveLength(5000);
  });

  it('stores a script-like body verbatim and returns it as JSON data', async () => {
    const body = '<script>alert(1)</script>';
    const c = await comment(author, body);

    expect(c.body).toBe(body);
  });
});
