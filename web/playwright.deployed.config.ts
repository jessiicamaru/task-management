import { defineConfig, devices } from '@playwright/test';

/*
 * The post-deploy suite (#67), against production:
 *
 *   E2E_BASE_URL=https://<site>.onrender.com \
 *   E2E_API_URL=https://<api>.onrender.com/api/v1 \
 *   E2E_EXPECTED_SHA=<commit> npx playwright test -c playwright.deployed.config.ts
 *
 * Separate from playwright.config.ts (the compose stack): different targets, and timeouts sized
 * for the free plan, whose API sleeps after 15 minutes idle and takes up to a minute to wake.
 * globalSetup wakes it before the first test, so the journey's own timeouts stay meaningful.
 */
if (!process.env.E2E_BASE_URL || !process.env.E2E_API_URL) {
  throw new Error('E2E_BASE_URL and E2E_API_URL are required for the deployed suite');
}

export default defineConfig({
  testDir: './e2e',
  testMatch: 'deployed.spec.ts',
  globalSetup: './e2e/deployed.setup.ts',
  forbidOnly: Boolean(process.env.CI),
  // No retry: a retry would hide exactly the flakiness this suite must not have (#67).
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  timeout: 120_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: process.env.E2E_BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    navigationTimeout: 60_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
