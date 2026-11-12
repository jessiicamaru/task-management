#!/usr/bin/env node
/**
 * Regenerates the README screenshots in docs/images/ (#68): the login screen, the task board and
 * the task drawer, in the light and the dark theme. Run against the compose stack with demo data:
 *
 *   docker compose up -d && docker compose exec api npm run seed
 *   cd web && npm run screenshots
 *
 * Re-run it whenever the UI changes, so the pictures never describe an older app.
 */
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { chromium } from '@playwright/test';

const BASE = process.env.SCREENSHOT_BASE_URL ?? 'http://localhost:5173';
const OUT = fileURLToPath(new URL('../../docs/images/', import.meta.url));
const VIEWPORT = { width: 1280, height: 800 };

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();

for (const theme of ['light', 'dark']) {
  const context = await browser.newContext({ viewport: VIEWPORT, colorScheme: theme });
  // The app's own theme setting, so the picture does not depend on the system preference.
  await context.addInitScript((value) => localStorage.setItem('task-mgmt-theme', value), theme);
  const page = await context.newPage();
  const shot = async (name) => {
    // The fault injector exists only on the dev server (import.meta.env.DEV); a deployed build
    // never shows it, so neither do the pictures.
    await page.addStyleTag({
      content: '[title="Dev-only fault injector"]{display:none!important}',
    });
    await page.screenshot({ path: `${OUT}${name}-${theme}.png` });
    console.log(`docs/images/${name}-${theme}.png`);
  };

  await page.goto(`${BASE}/login`);
  await page.getByLabel('Email Address').fill('alice@example.com');
  await shot('login');

  await page.getByLabel('Password').fill('Password123!');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await page.waitForURL('**/projects');

  // The seeded project with the most tasks, on its board.
  await page
    .getByRole('link', { name: /Website/ })
    .first()
    .click();
  await page.getByRole('link', { name: 'Open task board' }).click();
  await page.getByRole('region', { name: 'To Do column' }).getByRole('link').first().waitFor();
  await page.mouse.move(0, 0);
  await shot('board');

  await page.getByRole('region', { name: 'In Progress column' }).getByRole('link').first().click();
  await page.getByRole('dialog').getByLabel('Title').waitFor();
  await shot('task-drawer');

  await context.close();
}

await browser.close();
