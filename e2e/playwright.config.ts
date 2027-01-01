import { defineConfig, devices } from '@playwright/test';
import { DEFAULT_SERVER_PORT, HEALTH_PATH } from '@hub/protocol';

// Under the same path as on GitHub Pages.
const WEB_URL = 'http://localhost:4173/casualgamehub/';

export default defineConfig({
  testDir: 'tests',
  forbidOnly: !!process.env.CI,
  // A flaky test is a bug to fix, not to retry.
  retries: 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    // The engine of Safari.
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  // Runs the built apps. A server already on these ports is an error, so a
  // running `pnpm dev` is never tested by accident.
  webServer: [
    {
      command: 'pnpm --filter @hub/server start',
      // All test players share one address.
      env: { ADDRESS_LIMITS: 'off' },
      url: `http://localhost:${DEFAULT_SERVER_PORT}${HEALTH_PATH}`,
      reuseExistingServer: false,
    },
    {
      command: 'pnpm --filter @hub/web preview',
      url: WEB_URL,
      reuseExistingServer: false,
      // Lets Vite remove its lock file; a leftover one can block the next run.
      gracefulShutdown: { signal: 'SIGINT', timeout: 5000 },
    },
  ],
});
