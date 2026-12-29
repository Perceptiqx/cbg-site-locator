/**
 * Recorded api-replay fixtures: settled scores match Node parity (83 / 88).
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';
import { installGoldenFixtureRoutes } from './helpers/golden-fixture-routes.js';
import { waitAssessmentSettled } from './helpers/wait-assessment-settled.js';

const CASES = [
  { fixture: 'A', q: '16.875506,80.222448', score: '83' },
  { fixture: 'Kondapalli', q: '16.668135,80.544983', score: '88' },
];

for (const c of CASES) {
  test(`${c.fixture}: recorded replay score ${c.score}`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.addInitScript(() => { window.__ATLAS_E2E = true; });
    const replay = await installGoldenFixtureRoutes(page, c.fixture);
    await gotoDirectSite(page, '', c.q);
    await waitAssessmentSettled(page, { timeoutMs: 90_000 });

    const dump = await page.evaluate(() => {
      const A = window.__atlas?._lastScored;
      const parts = A?.score?.parts || {};
      const part100 = (k) => Math.round((parts[k]?.v ?? 0) * 100);
      const rows = [...document.querySelectorAll('.progress-sources span')].map((el) => ({
        label: el.textContent?.split(/\s{2,}/)[0]?.trim(),
        status: el.dataset.status,
      }));
      return {
        score: A?.score?.score != null ? Math.round(A.score.score) : null,
        parts: {
          economics: part100('economics'),
          offtake: part100('offtake'),
          feedstock: part100('feedstock'),
          water: part100('water'),
          power: part100('power'),
        },
        sources: rows,
        headline: document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim(),
      };
    });
    console.log(`${c.fixture} settled`, JSON.stringify(dump));
    expect(String(dump.score)).toBe(c.score);
    expect(dump.headline).toMatch(/Strong|Not yet verified|Not feasible/i);
    replay.assertNoUnhandled();
  });
}