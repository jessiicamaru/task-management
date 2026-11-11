import { expect, test } from '@playwright/test';

import { expectNoSeriousA11yViolations, newUser, registerViaApi } from './support';

/*
 * The path a user actually takes (#63): register → log in → create a project → invite a member →
 * create a task → move it across the board → comment → sign out. One meaningful journey, against
 * the real API and database.
 */
test('a new user runs a project from sign-up to sign-out', async ({ page, request }) => {
  const ada = newUser('Ada');
  const bob = newUser('Bob');
  await registerViaApi(request, bob);

  await test.step('register', async () => {
    await page.goto('/register');
    await page.getByLabel('Full Name').fill(ada.name);
    await page.getByLabel('Email Address').fill(ada.email);
    await page.getByLabel('Password').fill(ada.password);
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('status')).toContainText('Account created');
  });

  await test.step('log in', async () => {
    await expectNoSeriousA11yViolations(page, 'the login screen');
    await expect(page.getByLabel('Email Address')).toHaveValue(ada.email);
    await page.getByLabel('Password').fill(ada.password);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page).toHaveURL(/\/projects$/);
  });

  await test.step('create a project', async () => {
    await page.getByRole('button', { name: 'New Project' }).first().click();
    await page.getByLabel('Project Name').fill('Apollo');
    await page.getByRole('button', { name: 'Create Project' }).click();
    // Creating opens the new project.
    await expect(page.getByRole('heading', { name: 'Apollo' })).toBeVisible();
  });

  await test.step('invite a member', async () => {
    await page.getByRole('button', { name: /^Members/ }).click();
    await page.getByRole('button', { name: 'Add Member' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Email Address').fill(bob.email);
    await dialog.getByRole('button', { name: 'Add Member' }).click();
    await expect(page.getByRole('cell', { name: bob.email })).toBeVisible();
  });

  await test.step('create a task', async () => {
    await page.getByRole('button', { name: 'Overview' }).click();
    await page.getByRole('link', { name: 'Open task board' }).click();
    await page.getByRole('button', { name: 'New task' }).click();
    await page.getByRole('dialog').getByLabel('Title').fill('Write the launch notes');
    await page.getByRole('button', { name: 'Create task' }).click();
    await expect(
      page
        .getByRole('region', { name: 'To Do column' })
        .getByRole('link', { name: 'Write the launch notes' }),
    ).toBeVisible();
    await expectNoSeriousA11yViolations(page, 'the board');
  });

  await test.step('move it across the board', async () => {
    await page.getByLabel('Change status of Write the launch notes').selectOption('in_progress');
    await expect(
      page
        .getByRole('region', { name: 'In Progress column' })
        .getByRole('link', { name: 'Write the launch notes' }),
    ).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: 'To Do column' })
        .getByRole('link', { name: 'Write the launch notes' }),
    ).toHaveCount(0);
  });

  await test.step('comment', async () => {
    await page.getByRole('link', { name: 'Write the launch notes' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByLabel('Title')).toHaveValue('Write the launch notes');
    await expectNoSeriousA11yViolations(page, 'the task drawer');
    await drawer.getByLabel('Add a comment').fill('Draft is in the doc.');
    await drawer.getByRole('button', { name: 'Post comment' }).click();
    await expect(drawer.getByRole('listitem', { name: `Comment by ${ada.name}` })).toContainText(
      'Draft is in the doc.',
    );
    // It survives a reload: it reached the server.
    await page.reload();
    await expect(page.getByRole('dialog').getByText('Draft is in the doc.')).toBeVisible();
    await page.getByRole('button', { name: 'Close task' }).click();
  });

  await test.step('sign out', async () => {
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/projects');
    await expect(page).toHaveURL(/\/login/);
  });
});
