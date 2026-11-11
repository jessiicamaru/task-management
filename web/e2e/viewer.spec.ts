import { expect, test } from '@playwright/test';

import { API, newUser, registerViaApi, signIn } from './support';

/*
 * The authorization story (#63): a viewer sees no write actions, and forcing a hidden one fails at
 * the server — the UI hides, the server enforces (#58, #23).
 */
test('a viewer sees no write actions, and the server refuses them anyway', async ({
  page,
  request,
}) => {
  const owner = newUser('Olive');
  const viewer = newUser('Vic');
  const ownerToken = await registerViaApi(request, owner);
  const viewerToken = await registerViaApi(request, viewer);
  const asOwner = { Authorization: `Bearer ${ownerToken}` };
  const asViewer = { Authorization: `Bearer ${viewerToken}` };

  const project = (
    (await (
      await request.post(`${API}/projects`, { headers: asOwner, data: { name: 'Gemini' } })
    ).json()) as { project: { id: string } }
  ).project;
  const task = (
    (await (
      await request.post(`${API}/projects/${project.id}/tasks`, {
        headers: asOwner,
        data: { title: 'Read-only task' },
      })
    ).json()) as { task: { id: string } }
  ).task;
  expect(
    (
      await request.post(`${API}/projects/${project.id}/members`, {
        headers: asOwner,
        data: { email: viewer.email, role: 'viewer' },
      })
    ).status(),
  ).toBe(201);

  await signIn(page, viewer);

  await test.step('the project page offers nothing to change', async () => {
    await page.goto(`/projects/${project.id}`);
    await expect(page.getByRole('heading', { name: 'Gemini' })).toBeVisible();
    await expect(page.getByText('viewer', { exact: true }).first()).toBeVisible();
    for (const name of ['Edit', 'Delete Project']) {
      await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
    }
    await page.getByRole('button', { name: /^Members/ }).click();
    await expect(page.getByRole('cell', { name: owner.email })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add Member' })).toHaveCount(0);
  });

  await test.step('the board shows the task but no way to create or move one', async () => {
    await page.goto(`/projects/${project.id}/tasks`);
    await expect(page.getByRole('link', { name: 'Read-only task' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New task' })).toHaveCount(0);
    await expect(page.getByLabel('Change status of Read-only task')).toHaveCount(0);
  });

  await test.step('the task drawer has no comment composer and no delete', async () => {
    await page.getByRole('link', { name: 'Read-only task' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await expect(drawer.getByLabel('Add a comment')).toHaveCount(0);
    await expect(drawer.getByRole('button', { name: /delete/i })).toHaveCount(0);
  });

  await test.step('forcing the hidden actions fails at the server', async () => {
    const create = await request.post(`${API}/projects/${project.id}/tasks`, {
      headers: asViewer,
      data: { title: 'Sneaky' },
    });
    const move = await request.patch(`${API}/tasks/${task.id}/status`, {
      headers: asViewer,
      data: { status: 'done' },
    });
    const comment = await request.post(`${API}/tasks/${task.id}/comments`, {
      headers: asViewer,
      data: { body: 'hi' },
    });
    const invite = await request.post(`${API}/projects/${project.id}/members`, {
      headers: asViewer,
      data: { email: owner.email, role: 'admin' },
    });

    expect([create, move, comment, invite].map((r) => r.status())).toEqual([403, 403, 403, 403]);
    // And nothing changed.
    const after = (await (
      await request.get(`${API}/tasks/${task.id}`, { headers: asOwner })
    ).json()) as { task: { status: string; commentCount: number } };
    expect(after.task).toMatchObject({ status: 'todo', commentCount: 0 });
  });
});
