import { defineConfig } from '@playwright/test';

/** Runs against the website and API that are already started, with demonstration data. See docs/testing.md. */
export default defineConfig({
  testDir: 'e2e',
  testIgnore: 'mobile/**', // these need the app, see scripts/mobile-test.mjs
  outputDir: 'test-results/browser',
  timeout: 180_000,
  expect: { timeout: 10_000 },
  workers: Number(process.env.E2E_WORKERS ?? 3), // a busy computer needs fewer
  reporter: [['line'], ['json', { outputFile: 'test-results/browser/report.json' }]],
  use: {
    baseURL: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
    channel: 'msedge',
    trace: 'off',
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
  projects: [{ name: 'computer', use: { viewport: { width: 1366, height: 850 } } }, { name: 'phone', use: { viewport: { width: 390, height: 844 }, hasTouch: true } }],
});
