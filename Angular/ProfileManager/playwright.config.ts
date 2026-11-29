import { existsSync } from 'node:fs';
import { chromium, defineConfig, devices } from '@playwright/test';

/**
 * Playwright configuration for `ng e2e`.
 *
 * The Angular builder (`playwright-ng-schematics:playwright`) starts the dev server from the
 * `ProfileManager:serve:e2e` target and hands its address over via PLAYWRIGHT_TEST_BASE_URL.
 * That configuration swaps in `environment.e2e.ts`, so the browser only ever talks to the
 * local Firebase emulators started below, never to the real project.
 *
 * Run `pnpm emulators` + `pnpm start:e2e` manually and then `pnpm exec playwright test` to
 * iterate without restarting the servers each time.
 */
/**
 * Browser for the `chromium` project. Playwright's bundled Chromium is preferred; when it is not
 * installed (its CDN is unreachable on some networks) fall back to the installed Google Chrome.
 * PLAYWRIGHT_BROWSER_CHANNEL overrides the choice either way (e.g. `chrome`, `msedge`).
 */
const browserChannel =
  process.env['PLAYWRIGHT_BROWSER_CHANNEL'] ??
  (existsSync(chromium.executablePath()) ? undefined : 'chrome');

export default defineConfig({
  testDir: './e2e',
  // Tests run in parallel: every worker gets its own Firestore project (`demo-profilemanager-w<N>`)
  // on the shared emulator, so workers never see each other's data (see e2e/support/emulator.ts).
  // 4 workers is the sweet spot on a 10-core machine; PW_WORKERS=1 restores the serial run.
  fullyParallel: true,
  workers: Number(process.env['PW_WORKERS'] ?? 4),
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? 'github' : 'list',
  globalSetup: './e2e/support/global-setup.ts',
  use: {
    baseURL: process.env['PLAYWRIGHT_TEST_BASE_URL'] ?? 'http://127.0.0.1:4300',
    // Keep evidence of every failure, also locally where retries are off (on-first-retry would
    // never record anything there).
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      // Firestore security-rules tests: Node only, no browser.
      name: 'rules',
      testMatch: /rules\/.*\.spec\.ts$/,
    },
    {
      // 1280px wide, so the desktop table view is the one rendered.
      name: 'chromium',
      testIgnore: /rules\//,
      use: {
        ...devices['Desktop Chrome'],
        ...(browserChannel ? { channel: browserChannel } : {}),
      },
    },
  ],
  webServer: {
    // Resolved from node_modules/.bin, which `ng e2e`, `pnpm exec` and `npx` all put on PATH.
    // Deliberately not wrapped in `pnpm exec`: the wrapper detaches the emulator processes,
    // so Playwright could not terminate them and would hang on shutdown.
    // Output goes to emulator-debug.log (git-ignored by `*-debug.log`), so a failure that looks like
    // a Firestore/Auth emulator problem can be read afterwards instead of being thrown away.
    command:
      'firebase emulators:start --only auth,firestore --project demo-profilemanager > emulator-debug.log 2>&1',
    // Only one readiness URL is supported; global-setup.ts then waits for every emulator.
    url: 'http://127.0.0.1:8080/',
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
    // firebase-tools starts the Java Firestore emulator detached, so a plain SIGKILL of the
    // CLI would orphan it and leave port 8080 busy. SIGTERM lets the CLI shut everything down.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
