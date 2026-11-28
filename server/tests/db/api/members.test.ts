import type { Express } from 'express';
import { describe, expect, it } from 'vitest';

import { query } from '../../../src/db/pool.js';
import { projectsRepository } from '../../../src/modules/projects/projects.repository.js';
import { testApp } from '../../helpers/app.js';
import { authedRequest, registerUser, uniqueEmail, type TestUser } from '../../helpers/auth.js';
import { withFailingWrite } from '../../helpers/db.js';
import { addMember, makeProject, type TestProject } from '../../helpers/factories.js';
import { expectError, expectStatus } from '../../helpers/http.js';

const app = testApp();

async function team(appUnderTest: Express) {
  const [owner, admin, member] = await Promise.all([
    registerUser(appUnderTest, { name: 'Owner' }),
    registerUser(appUnderTest, { name: 'Admin' }),
    registerUser(appUnderTest, { name: 'Member' }),
  ]);
  const project = await makeProject(appUnderTest, owner);
  await addMember(appUnderTest, owner, project, admin, 'admin');
  await addMember(appUnderTest, owner, project, member, 'member');
  return { owner, admin, member, project };
}

const members = async (by: TestUser, project: TestProject) =>
  expectStatus(await authedRequest(app, by).get(`/api/v1/projects/${project.id}/members`), 200).body
    .members as { id: string; role: string }[];

const roleOf = async (by: TestUser, project: TestProject, user: TestUser) =>
  (await members(by, project)).find((m) => m.id === user.id)?.role;

describe('project members', () => {
  it('adds a registered user by email, in any case', async () => {
    const { owner, project } = await team(app);
    const carol = await registerUser(app, { name: 'Carol' });

    const res = expectStatus(
      await authedRequest(app, owner)
        .post(`/api/v1/projects/${project.id}/members`)
        .send({ email: carol.email.toUpperCase(), role: 'viewer' }),
      201,
    );

    expect(res.body.member).toEqual({
      id: carol.id,
      name: 'Carol',
      email: carol.email,
      role: 'viewer',
      joinedAt: expect.any(String),
    });
  });

  it('answers an unknown email with 404 user_not_found', async () => {
    const { owner, project } = await team(app);

    expectError(
      await authedRequest(app, owner)
        .post(`/api/v1/projects/${project.id}/members`)
        .send({ email: uniqueEmail('nobody'), role: 'member' }),
      404,
      'user_not_found',
    );
  });

  it('answers a duplicate with 409 member_already_exists', async () => {
    const { owner, member, project } = await team(app);

    expectError(
      await authedRequest(app, owner)
        .post(`/api/v1/projects/${project.id}/members`)
        .send({ email: member.email, role: 'viewer' }),
      409,
      'member_already_exists',
    );
  });

  it('lets an admin grant member and viewer, but not admin or owner', async () => {
    const { admin, project } = await team(app);
    const [x, y] = await Promise.all([registerUser(app), registerUser(app)]);
    const add = (email: string, role: string) =>
      authedRequest(app, admin)
        .post(`/api/v1/projects/${project.id}/members`)
        .send({ email, role });

    expectError(await add(x.email, 'admin'), 403, 'forbidden');
    // 'owner' is not even a role you can add with: the schema refuses it.
    expectError(await add(x.email, 'owner'), 422, 'validation_failed');
    expectStatus(await add(y.email, 'member'), 201);
  });

  it('lets nobody change their own role', async () => {
    const { owner, admin, project } = await team(app);

    for (const self of [owner, admin]) {
      expectError(
        await authedRequest(app, self)
          .patch(`/api/v1/projects/${project.id}/members/${self.id}`)
          .send({ role: 'viewer' }),
        403,
        'forbidden',
      );
    }
    expect(await roleOf(owner, project, owner)).toBe('owner');
    expect(await roleOf(owner, project, admin)).toBe('admin');
  });

  it('does not let an admin demote another admin or touch the owner', async () => {
    const { owner, admin, project } = await team(app);
    const admin2 = await registerUser(app);
    await addMember(app, owner, project, admin2, 'admin');
    const patch = (target: TestUser) =>
      authedRequest(app, admin)
        .patch(`/api/v1/projects/${project.id}/members/${target.id}`)
        .send({ role: 'member' });

    expectError(await patch(admin2), 403, 'forbidden');
    expectError(await patch(owner), 403, 'forbidden');
  });

  it('refuses to let the last owner leave (409 last_owner)', async () => {
    const { owner, admin, project } = await team(app);

    expectError(
      await authedRequest(app, owner).delete(`/api/v1/projects/${project.id}/members/me`),
      409,
      'last_owner',
    );
    // An admin may not remove an owner at all: that is a permission refusal (403), not the
    // last-owner conflict, which only an owner can do anything about (#141).
    expectError(
      await authedRequest(app, admin).delete(`/api/v1/projects/${project.id}/members/${owner.id}`),
      403,
      'forbidden',
    );
    expect(await roleOf(owner, project, owner)).toBe('owner');
  });

  it('transfers ownership: the new owner, the old one demoted to admin, owner_id moved', async () => {
    const { owner, member, project } = await team(app);

    expectStatus(
      await authedRequest(app, owner)
        .post(`/api/v1/projects/${project.id}/transfer-ownership`)
        .send({ userId: member.id }),
      200,
    );

    const roles = await members(member, project);
    expect(roles.filter((m) => m.role === 'owner').map((m) => m.id)).toEqual([member.id]);
    expect(roles.find((m) => m.id === owner.id)?.role).toBe('admin');
    const detail = expectStatus(
      await authedRequest(app, member).get(`/api/v1/projects/${project.id}`),
      200,
    );
    expect(detail.body.project.ownerId).toBe(member.id);
    // The old owner can now leave; the new one cannot.
    expectStatus(
      await authedRequest(app, owner).delete(`/api/v1/projects/${project.id}/members/me`),
      204,
    );
  });

  it('transfers ownership atomically: a failure half-way changes nothing', async () => {
    const { owner, member, project } = await team(app);

    // The last statement of the transfer demotes the old owner; make exactly that one fail.
    await withFailingWrite(
      'project_members',
      'UPDATE',
      `NEW.user_id = '${owner.id}' AND NEW.role = 'admin'`,
      async () => {
        expectStatus(
          await authedRequest(app, owner)
            .post(`/api/v1/projects/${project.id}/transfer-ownership`)
            .send({ userId: member.id }),
          500,
        );
      },
    );

    expect(await roleOf(owner, project, owner)).toBe('owner');
    expect(await roleOf(owner, project, member)).toBe('member');
    const detail = expectStatus(
      await authedRequest(app, owner).get(`/api/v1/projects/${project.id}`),
      200,
    );
    expect(detail.body.project.ownerId).toBe(owner.id);
  });

  it('leaves the project untouched when the new owner left just before the transfer ran', async () => {
    const { owner, member, project } = await team(app);
    // The service checked membership; then the member left. Run the repository step as it would
    // run after that race.
    await query('DELETE FROM project_members WHERE project_id = $1 AND user_id = $2', [
      project.id,
      member.id,
    ]);

    await expect(
      projectsRepository.transferOwnership(project.id, owner.id, member.id),
    ).rejects.toMatchObject({ statusCode: 404, code: 'not_found' });

    expect(await roleOf(owner, project, owner)).toBe('owner');
    const detail = expectStatus(
      await authedRequest(app, owner).get(`/api/v1/projects/${project.id}`),
      200,
    );
    expect(detail.body.project.ownerId).toBe(owner.id);
  });

  it('refuses a transfer to someone who is not a member', async () => {
    const { owner, project } = await team(app);
    const outsider = await registerUser(app);

    expectError(
      await authedRequest(app, owner)
        .post(`/api/v1/projects/${project.id}/transfer-ownership`)
        .send({ userId: outsider.id }),
      404,
      'not_found',
    );
  });
});
