/**
 * Optional: PLAYWRIGHT_DUMP_PIN=Kondapalli PLAYWRIGHT_DUMP_OUT=/path/out.json npx playwright test browser-replay-dump.spec.js
 */
import { test } from '@playwright/test';
import fs from 'node:fs';
import { gotoDirectSite } from './direct-site-entry.js';
import { installGoldenFixtureRoutes } from './helpers/golden-fixture-routes.js';
import { waitAssessmentSettled } from './helpers/wait-assessment-settled.js';
import { snapshotAssessment } from '../test/helpers/golden-parity-expect.js';

const PIN = process.env.PLAYWRIGHT_DUMP_PIN || '';
const OUT = process.env.PLAYWRIGHT_DUMP_OUT || '';

test.skip(!PIN || !OUT, 'Set PLAYWRIGHT_DUMP_PIN and PLAYWRIGHT_DUMP_OUT');

const COORDS = {
  Kondapalli: '16.668135,80.544983',
  A: '16.875506,80.222448',
};

test(`browser replay dump ${PIN}`, async ({ page }) => {
  await installGoldenFixtureRoutes(page, PIN);
  await gotoDirectSite(page, process.env.PREVIEW_URL || '', COORDS[PIN] || PIN);
  await waitAssessmentSettled(page);
  const payload = await page.evaluate(() => {
    const A = window.__atlas?._lastScored;
    const analysis = window.__atlas?._lastAnalysis;
    const live = window.__atlas?._lastLive;
    return { analysis, live, engine: A };
  });
  const snap = payload.engine ? snapshotAssessment(payload.engine) : null;
  fs.writeFileSync(OUT, JSON.stringify({ pin: PIN, snapshot: snap, ...payload }, null, 2));
});