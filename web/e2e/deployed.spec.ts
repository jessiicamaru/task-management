import { expect, test, type ConsoleMessage } from '@playwright/test';

import { API, loginViaApi, newUser } from './support';

/*
 * Post-deploy journey against PRODUCTION (#67): the deployed static site talking to the deployed
 * API. It runs after every deploy of both services, on demand and daily (.github/workflows/
 * deployed-e2e.yml), and only through playwright.deployed.config.ts, never against compose.
 *
 * It targets the seams between the two deployments, which no local test can see:
 *   - CORS_ORIGINS out of sync with the site origin  -> login refused (403), or a CORS error
 *   - a missing SPA rewrite                          -> a deep link 404s after a hard reload
 *   - a missing /api/* rewrite                       -> the UI cannot reach the API at all
 *   - the refresh cookie lost through the rewrite    -> signed out after a reload
 *   - the old instance still serving                 -> /healthz names another commit
 * The reload also proves the silent refresh in production: the access token lives in memory only,
 * and the refresh token in an HttpOnly cookie (#152), so the reloaded page is authenticated solely
 * by the browser sending that cookie to POST /auth/refresh, through the site's own origin.
 *
 * Test data: each run registers a unique `deployed-…@e2e.test` user and deletes its project at the
 * end. Users cannot be deleted through the API yet; docs/deployment-render.md has the sweep.
 */
const EXPECTED_SHA = process.env.E2E_EXPECTED_SHA;

test('the deployed site and API work together, end to end', async ({ page, request }) => {
  const user = newUser('Deployed');
  const crossOriginErrors: string[] = [];
  const onConsole = (msg: ConsoleMessage) => {
    const text = msg.text();
    if (msg.type() === 'error' && /CORS|Access-Control|Failed to fetch/i.test(text)) {
      crossOriginErrors.push(text);
    }
  };
  page.on('console', onConsole);
  let projectUrl = '';

  try {
    await test.step('the API serves the deployed commit', async () => {
      const res = await request.get(`${API.replace(/\/api\/v1$/, '')}/healthz`);
      expect(res.status()).toBe(200);
      const { version } = (await res.json()) as { version: string };
      if (EXPECTED_SHA) {
        expect(version, 'the old instance is still serving').toContain(EXPECTED_SHA.slice(0, 7));
      }
    });

    await test.step('register', async () => {
      await page.goto('/register');
      await page.getByLabel('Full Name').fill(user.name);
      await page.getByLabel('Email Address').fill(user.email);
      await page.getByLabel('Password').fill(user.password);
      await page.getByRole('button', { name: 'Create Account' }).click();
      await expect(page).toHaveURL(/\/login$/);
    });

    await test.step('log in', async () => {
      await page.getByLabel('Password').fill(user.password);
      await page.getByRole('button', { name: 'Sign In' }).click();
      await expect(page).toHaveURL(/\/projects$/);
    });

    await test.step('the refresh token is a first-party HttpOnly cookie, unreadable by script', async () => {
      const site = new URL(page.url());
      const refresh = (await page.context().cookies()).find((c) => c.name === 'tm_refresh');
      expect(refresh, 'login set the refresh cookie on the site').toMatchObject({
        domain: site.hostname,
        path: '/api/v1/auth',
        httpOnly: true,
        secure: true,
        sameSite: 'Strict',
      });
      // A string: the e2e project has no DOM types; this runs in the page.
      const readable = String(
        await page.evaluate(
          'JSON.stringify({ ...localStorage, ...sessionStorage, cookie: document.cookie })',
        ),
      );
      expect(readable).not.toContain(refresh!.value);
    });

    await test.step('create a project and a task', async () => {
      await page.getByRole('button', { name: 'New Project' }).first().click();
      await page.getByLabel('Project Name').fill('Post-deploy check');
      await page.getByRole('button', { name: 'Create Project' }).click();
      await expect(page.getByRole('heading', { name: 'Post-deploy check' })).toBeVisible();
      projectUrl = page.url();

      await page.getByRole('link', { name: 'Open task board' }).click();
      await page.getByRole('button', { name: 'New task' }).click();
      await page.getByRole('dialog').getByLabel('Title').fill('Verify the deploy');
      await page.getByRole('button', { name: 'Create task' }).click();
      await expect(
        page
          .getByRole('region', { name: 'To Do column' })
          .getByRole('link', { name: 'Verify the deploy' }),
      ).toBeVisible();
    });

    await test.step('move it to in progress', async () => {
      await page.getByLabel('Change status of Verify the deploy').selectOption('in_progress');
      await expect(
        page
          .getByRole('region', { name: 'In Progress column' })
          .getByRole('link', { name: 'Verify the deploy' }),
      ).toBeVisible();
    });

    await test.step('comment', async () => {
      await page.getByRole('link', { name: 'Verify the deploy' }).click();
      const drawer = page.getByRole('dialog');
      await drawer.getByLabel('Add a comment').fill('Deployed and checked.');
      // The drawer shows the comment before the server has answered. Wait for the POST itself, or
      // the reload below can cancel it: over a real network it is still in flight (seen on the
      // first production run, where the reloaded drawer had no comment).
      const posted = page.waitForResponse(
        (res) => res.request().method() === 'POST' && /\/tasks\/[^/]+\/comments$/.test(res.url()),
      );
      await drawer.getByRole('button', { name: 'Post comment' }).click();
      expect((await posted).status(), 'the comment reached the API').toBe(201);
      await expect(drawer.getByText('Deployed and checked.')).toBeVisible();
    });

    await test.step('a hard reload on a deep link keeps the page and the session', async () => {
      // The task drawer's URL is a deep link the static host has no file for: only the /* rewrite
      // serves it, and only POST /auth/refresh can restore the session, cross-origin.
      await page.reload();
      await expect(page).not.toHaveURL(/\/login/);
      await expect(page.getByRole('dialog').getByText('Deployed and checked.')).toBeVisible();
      await page.getByRole('button', { name: 'Close task' }).click();
    });

    await test.step('sign out', async () => {
      await page.getByRole('button', { name: 'Sign out' }).click();
      await expect(page).toHaveURL(/\/login/);
      await page.goto('/projects');
      await expect(page).toHaveURL(/\/login/);
    });

    expect(crossOriginErrors, 'CORS_ORIGINS must list the site origin exactly').toEqual([]);
  } catch (error) {
    // A blocked request makes some later step time out; name the real cause instead.
    if (crossOriginErrors.length > 0) {
      throw new Error(
        `The browser blocked API calls as cross-origin: the API's CORS_ORIGINS does not list ` +
          `${new URL(page.url()).origin}.\n${crossOriginErrors.join('\n')}`,
        { cause: error },
      );
    }
    throw error;
  } finally {
    page.off('console', onConsole);
    // Remove what this run created, even when a step failed. The project cascades to its tasks,
    // comments and memberships.
    const id = /\/projects\/([0-9a-f-]{36})/.exec(projectUrl)?.[1];
    if (id) {
      const token = await loginViaApi(request, user);
      const res = await request.delete(`${API}/projects/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status(), 'cleanup: delete the project').toBe(204);
    }
  }
});
