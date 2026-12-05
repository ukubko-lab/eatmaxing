// Testy appky v prohlizeci (Playwright). Spusteni: npm install && npx playwright install chromium && npm test
const { defineConfig, devices } = require('@playwright/test');
module.exports = defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.js',
  timeout: 60000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { ...devices['Pixel 7'], locale: 'cs-CZ', trace: 'off' },
});
