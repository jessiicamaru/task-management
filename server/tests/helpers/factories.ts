import type { Express } from 'express';

import { authedRequest, type TestUser } from './auth.js';
import { expectStatus } from './http.js';

/*
 * Build data through the API with sensible defaults, so a test names only the field it is about:
 * `makeTask(app, alice, project, { priority: 'urgent' })`.
 */

export interface TestProject {
  id: string;
  name: string;
}

export interface TestTask {
  id: string;
  projectId: string;
  title: string;
  status: string;
  priority: string;
}

let counter = 0;
const next = () => (counter += 1);

export async function makeProject(
  app: Express,
  owner: TestUser,
  overrides: { name?: string; description?: string } = {},
): Promise<TestProject> {
  const res = expectStatus(
    await authedRequest(app, owner)
      .post('/api/v1/projects')
      .send({ name: `Project ${next()}`, ...overrides }),
    201,
  );
  return (res.body as { project: TestProject }).project;
}

export async function makeTask(
  app: Express,
  user: TestUser,
  project: Pick<TestProject, 'id'>,
  overrides: Record<string, unknown> = {},
): Promise<TestTask> {
  const res = expectStatus(
    await authedRequest(app, user)
      .post(`/api/v1/projects/${project.id}/tasks`)
      .send({ title: `Task ${next()}`, ...overrides }),
    201,
  );
  return (res.body as { task: TestTask }).task;
}

/** Adds an existing user to a project with a role (the caller must be owner or admin). */
export async function addMember(
  app: Express,
  by: TestUser,
  project: Pick<TestProject, 'id'>,
  member: Pick<TestUser, 'email'>,
  role: 'admin' | 'member' | 'viewer',
): Promise<void> {
  expectStatus(
    await authedRequest(app, by)
      .post(`/api/v1/projects/${project.id}/members`)
      .send({ email: member.email, role }),
    201,
  );
}
