import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.', outputDir: '../../test-results/browser/mobile', timeout: 120_000, expect: { timeout: 15_000 }, workers: 1,
  reporter: [['line'], ['json', { outputFile: '../../test-results/browser/mobile.json' }]],
  use: { ...devices['Pixel 7'], baseURL: 'http://127.0.0.1:3200', channel: 'msedge', trace: 'off' },
});
