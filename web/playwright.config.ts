import { defineConfig, devices } from '@playwright/test';

/*
 * End-to-end tests against the running compose stack (#65):
 *
 *   RATE_LIMIT_MAX=10000 docker compose up -d     # repository root
 *   npm run test:e2e                              # web/
 *
 * One browser drives a whole journey from one IP, past the default 100 requests/minute, hence the
 * raised limit. Every test registers its own users, so runs never collide and can repeat.
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:5173';

export default defineConfig({
  testDir: './e2e',
  // The post-deploy suite runs against production, only through playwright.deployed.config.ts.
  testIgnore: 'deployed.spec.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    // A failure in CI with no trace is close to unusable (#63).
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  // Chromium on every PR; WebKit and Firefox can be added on main if they earn their minutes.
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
