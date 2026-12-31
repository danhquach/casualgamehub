import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.LIVE_URL;
if (!baseURL?.endsWith('/')) throw new Error('Set LIVE_URL to the address of the site, ending in /');

/** Checks the deployed site. */
export default defineConfig({
  testDir: 'live',
  timeout: 240_000,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
