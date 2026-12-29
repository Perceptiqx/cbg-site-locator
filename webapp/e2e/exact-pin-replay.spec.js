/**
 * Whole-page results on recorded data for pins whose 0.01° cell centre gives a different answer.
 * The recordings hold the replies for the exact pins, plus the site-data refresh every normal load receives.
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';
import { installGoldenFixtureRoutes } from './helpers/golden-fixture-routes.js';
import { waitAssessmentSettled } from './helpers/wait-assessment-settled.js';

const SITES = [
  { id: 'A-exact', q: '16.875506,80.222448', headline: /^Strong/, score: '83' },
  { id: 'Kondapalli-exact', q: '16.668135,80.544983', headline: /^Strong/, score: '88' },
  { id: 'Penuganchiprolu-exact', q: '16.88711,80.24327', headline: /^Not feasible/, score: '—', canal: '0.08' },
  { id: 'Krishna-exact', q: '16.4953,80.6044', headline: /^Feasible with conditions/, score: /^\d+$/ },
];

for (const s of SITES) {
  test(`${s.id}: ${s.score instanceof RegExp ? 'has a score' : s.score} on exact-pin recordings`, async ({ page }) => {
    const replay = await installGoldenFixtureRoutes(page, s.id);
    const refreshed = page.waitForResponse(r => r.url().includes('/api/refresh'));
    await gotoDirectSite(page, '', s.q);
    await refreshed;
    await waitAssessmentSettled(page, { stableMs: 5000 });
    await expect(page.locator('[data-feature="decision-verdict"] h1')).toHaveText(s.headline);
    await expect(page.locator('[data-feature="decision-gauge-score"] strong.m88-num')).toHaveText(s.score);
    const gates = page.locator('[data-feature="decision-gates"]');
    if (s.canal) await expect(gates).toContainText(`Well / water course ${s.canal} km`);
    else await expect(gates).not.toContainText('Well / water course');
    replay.assertNoUnhandled();
  });
}
