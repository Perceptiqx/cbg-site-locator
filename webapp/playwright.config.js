import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.PW_PORT || 4173);

export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: { timeout: 60_000 },
  fullyParallel: false,
  retries: 1,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  // When shooting a deployed Vercel preview, skip the local vite server.
  webServer: process.env.PREVIEW_URL
    ? undefined
    : {
      command: `npm run build && npx vite preview --host 127.0.0.1 --port ${PORT}`,
      port: PORT,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
