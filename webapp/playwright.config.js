import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.PW_PORT || 4173);
const PREVIEW = process.env.PREVIEW_URL || '';
const BYPASS = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || '';

/** Extra headers / query for Vercel Deployment Protection when a bypass secret is present. */
const previewHeaders = BYPASS
  ? { 'x-vercel-protection-bypass': BYPASS, 'x-vercel-set-bypass-cookie': 'true' }
  : undefined;

export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: { timeout: 60_000 },
  fullyParallel: false,
  retries: 1,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: PREVIEW || `http://127.0.0.1:${PORT}`,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    ...(previewHeaders ? { extraHTTPHeaders: previewHeaders } : {}),
    ...(process.env.PW_STORAGE_STATE ? { storageState: process.env.PW_STORAGE_STATE } : {}),
  },
  // When shooting a deployed Vercel preview, skip the local vite server.
  webServer: PREVIEW
    ? undefined
    : {
      command: `npm run build && npx vite preview --host 127.0.0.1 --port ${PORT}`,
      port: PORT,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
