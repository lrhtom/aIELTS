import { defineConfig, devices } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Global setup starts one isolated server for the React browser tests.
export default defineConfig({
  testDir: './e2e',

  // The browser check is a security gate: an empty run must fail instead of reporting success, and a stray `.only`
  // must not silently shrink the suite to one test.
  forbidOnly: true,
  fullyParallel: false,
  workers: 1,

  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],

  // Artifacts are written outside the repository so a failing run never leaves the working tree dirty.
  outputDir: join(tmpdir(), 'aielts-e2e-results'),

  globalSetup: './e2e/global-setup.ts',

  use: {
    // A trace is kept only when a test fails; it carries the page's console and network activity.
    trace: 'retain-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
