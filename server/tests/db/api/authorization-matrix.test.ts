import type { Express } from 'express';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildOpenApiDocument } from '../../../src/openapi/document.js';
import { testApp } from '../../helpers/app.js';
import { authedRequest, registerUser, type TestUser } from '../../helpers/auth.js';
import { addMember, makeProject, makeTask } from '../../helpers/factories.js';
import { expectStatus } from '../../helpers/http.js';

/*
 * The authorization matrix (#23), one test per (role × endpoint) cell, generated from TABLE below.
 *
 * Every cell gets a fresh project, so a destructive call (delete the project, leave it, transfer it)
 * cannot change the next cell's answer. `none` is a registered user who is not a member: it must get
 * 404, exactly like a project that does not exist — never 403, which would confirm the id.
 *
 * The last test compares TABLE with the OpenAPI document (itself checked against the router by
 * tests/integration/openapi.test.ts): a new project-, task- or comment-scoped endpoint fails here
 * until someone decides what each role gets from it.
 */

type Role = 'owner' | 'admin' | 'member' | 'viewer' | 'none';
const ROLES: Role[] = ['owner', 'admin', 'member', 'viewer', 'none'];

interface Fixture {
  projectId: string;
  taskId: string;
  /** A comment written by `target`, so nobody in ROLES is its author. */
  commentId: string;
  target: TestUser;
  invitee: TestUser;
}

interface Cell {
  method: 'get' | 'post' | 'patch' | 'delete';
  /** As documented: {id}, {userId}, {taskId}. */
  path: string;
  url: (f: Fixture) => string;
  body?: (f: Fixture) => Record<string, unknown>;
  /** The status each member role gets; `none` is always 404. */
  expect: Record<Exclude<Role, 'none'>, number>;
}

const P = (f: Fixture) => `/api/v1/projects/${f.projectId}`;
const T = (f: Fixture) => `/api/v1/tasks/${f.taskId}`;

const everyone = (status: number) => ({
  owner: status,
  admin: status,
  member: status,
  viewer: status,
});
const writers = (status: number) => ({ owner: status, admin: status, member: status, viewer: 403 });
const managers = (status: number) => ({ owner: status, admin: status, member: 403, viewer: 403 });
const ownerOnly = (status: number) => ({ owner: status, admin: 403, member: 403, viewer: 403 });

const TABLE: Cell[] = [
  { method: 'get', path: '/projects/{id}', url: P, expect: everyone(200) },
  {
    method: 'patch',
    path: '/projects/{id}',
    url: P,
    body: () => ({ name: 'Renamed' }),
    expect: managers(200),
  },
  { method: 'delete', path: '/projects/{id}', url: P, expect: ownerOnly(204) },
  {
    method: 'get',
    path: '/projects/{id}/members',
    url: (f) => `${P(f)}/members`,
    expect: everyone(200),
  },
  {
    method: 'post',
    path: '/projects/{id}/members',
    url: (f) => `${P(f)}/members`,
    body: (f) => ({ email: f.invitee.email, role: 'viewer' }),
    expect: managers(201),
  },
  {
    method: 'patch',
    path: '/projects/{id}/members/{userId}',
    url: (f) => `${P(f)}/members/${f.target.id}`,
    body: () => ({ role: 'viewer' }),
    expect: managers(200),
  },
  {
    method: 'delete',
    path: '/projects/{id}/members/{userId}',
    url: (f) => `${P(f)}/members/${f.target.id}`,
    expect: managers(204),
  },
  {
    method: 'delete',
    path: '/projects/{id}/members/me',
    url: (f) => `${P(f)}/members/me`,
    // Anyone may leave, except the last owner (409 last_owner).
    expect: { owner: 409, admin: 204, member: 204, viewer: 204 },
  },
  {
    method: 'post',
    path: '/projects/{id}/transfer-ownership',
    url: (f) => `${P(f)}/transfer-ownership`,
    body: (f) => ({ userId: f.target.id }),
    expect: ownerOnly(200),
  },
  {
    method: 'post',
    path: '/projects/{id}/tasks',
    url: (f) => `${P(f)}/tasks`,
    body: () => ({ title: 'A task' }),
    expect: writers(201),
  },
  {
    method: 'get',
    path: '/projects/{id}/tasks',
    url: (f) => `${P(f)}/tasks`,
    expect: everyone(200),
  },
  { method: 'get', path: '/tasks/{id}', url: T, expect: everyone(200) },
  {
    method: 'patch',
    path: '/tasks/{id}',
    url: T,
    body: () => ({ title: 'Edited' }),
    expect: writers(200),
  },
  {
    method: 'patch',
    path: '/tasks/{id}/status',
    url: (f) => `${T(f)}/status`,
    body: () => ({ status: 'in_progress' }),
    expect: writers(200),
  },
  {
    method: 'patch',
    path: '/tasks/{id}/assignee',
    url: (f) => `${T(f)}/assignee`,
    body: (f) => ({ assigneeId: f.target.id }),
    expect: writers(200),
  },
  { method: 'delete', path: '/tasks/{id}', url: T, expect: writers(204) },
  {
    method: 'get',
    path: '/tasks/{taskId}/comments',
    url: (f) => `${T(f)}/comments`,
    expect: everyone(200),
  },
  {
    method: 'post',
    path: '/tasks/{taskId}/comments',
    url: (f) => `${T(f)}/comments`,
    body: () => ({ body: 'A comment' }),
    expect: writers(201),
  },
  {
    method: 'patch',
    path: '/comments/{id}',
    url: (f) => `/api/v1/comments/${f.commentId}`,
    body: () => ({ body: 'Edited' }),
    // Only the author edits, whatever their role; nobody in ROLES wrote this comment.
    expect: everyone(403),
  },
  {
    method: 'delete',
    path: '/comments/{id}',
    url: (f) => `/api/v1/comments/${f.commentId}`,
    // The author, or a project owner/admin (moderation).
    expect: managers(204),
  },
];

let app: Express;
let users: Record<Role, TestUser>;
let target: TestUser;
let invitee: TestUser;

beforeAll(async () => {
  app = testApp();
  const all = await Promise.all(
    [...ROLES, 'target', 'invitee'].map((name) => registerUser(app, { name })),
  );
  users = Object.fromEntries(ROLES.map((role, i) => [role, all[i]!])) as Record<Role, TestUser>;
  target = all[ROLES.length]!;
  invitee = all[ROLES.length + 1]!;
});

async function freshFixture(): Promise<Fixture> {
  const project = await makeProject(app, users.owner);
  await addMember(app, users.owner, project, users.admin, 'admin');
  await addMember(app, users.owner, project, users.member, 'member');
  await addMember(app, users.owner, project, users.viewer, 'viewer');
  await addMember(app, users.owner, project, target, 'member');
  const task = await makeTask(app, users.owner, project);
  const comment = expectStatus(
    await authedRequest(app, target)
      .post(`/api/v1/tasks/${task.id}/comments`)
      .send({ body: 'Written by the target' }),
    201,
  ).body as { comment: { id: string } };
  return {
    projectId: project.id,
    taskId: task.id,
    commentId: comment.comment.id,
    target,
    invitee,
  };
}

describe.each(TABLE)('$method $path', (cell) => {
  const cases = ROLES.map((role) => ({
    role,
    status: role === 'none' ? 404 : cell.expect[role],
  }));

  it.each(cases)('$role → $status', async ({ role, status }) => {
    const fixture = await freshFixture();
    let call = authedRequest(app, users[role])[cell.method](cell.url(fixture));
    if (cell.body) call = call.send(cell.body(fixture));

    expectStatus(await call, status);
  });
});

describe('the matrix itself', () => {
  it('has a row for every project-, task- and comment-scoped endpoint in the API', () => {
    const scoped = /^\/api\/v1\/(projects\/\{id\}|tasks|comments)/;
    const documented = Object.entries(buildOpenApiDocument().paths ?? {})
      .filter(([path]) => scoped.test(path))
      .flatMap(([path, item]) =>
        (['get', 'post', 'patch', 'put', 'delete'] as const)
          .filter((method) => item?.[method])
          .map((method) => `${method} ${path.replace('/api/v1', '')}`),
      )
      .sort();

    expect(TABLE.map((cell) => `${cell.method} ${cell.path}`).sort()).toEqual(documented);
  });
});
