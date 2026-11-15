import { defineConfig, devices } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Discovery is safe without infrastructure. Execution must go through the harness.
const file = process.env.PROJECTFLOW_E2E_CONFIG;
if (!file && !process.argv.includes('--list')) {
  throw new Error('Use npm run test:e2e; an owned local fixture is required.');
}
const runtime = file ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
const suite = runtime?.suite ?? process.env.PROJECTFLOW_E2E_SUITE ?? 'smoke';
if (!['smoke', 'core', 'expanded'].includes(suite)) throw new Error('Unknown E2E suite.');
if (runtime) {
  for (const value of [runtime.site, runtime.backendOrigin]) {
    const url = new URL(value);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.port === '55432') {
      throw new Error('Only owned loopback services are allowed.');
    }
  }
  if (!/^[a-f0-9]{12}$/.test(runtime.runId)) throw new Error('Invalid fixture ownership.');
  const browser = new URL(runtime.browserEndpoint);
  if (browser.protocol !== 'ws:' || browser.hostname !== '127.0.0.1') throw new Error('Owned browser required.');
}

export default defineConfig({
  testDir: './e2e',
  testMatch: `${suite}/**/*.spec.ts`,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  reporter: [['./e2e/reporter.ts']],
  outputDir: runtime?.outputDir ?? 'test-results/discovery',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: runtime?.site,
    connectOptions: runtime ? { wsEndpoint: runtime.browserEndpoint } : undefined,
    trace: 'off',
    video: 'off',
    screenshot: 'off', // Failure fixture masks inputs and the development overlay.
    serviceWorkers: 'block',
    actionTimeout: 30_000,
    navigationTimeout: 45_000,
    storageState: { cookies: [], origins: [] },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
