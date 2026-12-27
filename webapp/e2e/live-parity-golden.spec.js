/**
 * T1.1 3c — built app + recorded /api replay + committed OB tiles vs Node (same replay stack).
 * GOLDEN_PARITY numbers stay frozen until product owners pick baseline; this spec only checks UI ↔ Node.
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';
import { installGoldenFixtureRoutes } from './helpers/golden-fixture-routes.js';
import { evaluateGoldenWithApiReplay } from '../test/helpers/golden-eval-api-replay.mjs';
import { hardGateBlocksScore } from '../src/sitescore.js';

const PINS = [
  { id: 'A', q: '16.875506,80.222448' },
  { id: 'Guntur_centre', q: '16.3067,80.4365' },
  { id: 'Kolleru', q: '16.62,81.2' },
  { id: 'Kondapalli', q: '16.668135,80.544983' },
];

async function waitScoreReady(page) {
  await page.waitForFunction(() => {
    const root = document.querySelector('[data-feature="decision-verdict"]');
    const h1 = root?.querySelector('h1')?.textContent?.trim() || '';
    if (/Checking live sources|Confirming location|could not be confirmed/i.test(h1)) return false;
    if (/^Provisional\b/i.test(h1)) return false;
    const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
    const gateFail = /Not feasible/i.test(h1);
    if (!gateFail && !/^\d+$/.test(gauge)) return false;
    return h1.length > 0;
  }, null, { timeout: 180_000 });
}

async function readUiAssessment(page) {
  return page.evaluate(() => {
    const headline = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim() || '';
    const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
    const parts = {};
    for (const row of document.querySelectorAll('[data-feature="decision-parts"] tbody tr')) {
      const label = row.querySelector('th[scope="row"]')?.textContent?.trim();
      const val = row.querySelector('td')?.textContent?.trim();
      if (label && val) parts[label.toLowerCase()] = val;
    }
    return { headline, gauge };
  });
}

for (const pin of PINS) {
  test(`live-parity fixture replay ${pin.id}`, async ({ page }) => {
    const node = await evaluateGoldenWithApiReplay(pin.id);

    const routeCtl = await installGoldenFixtureRoutes(page, pin.id);
    await gotoDirectSite(page, process.env.PREVIEW_URL || '', pin.q);
    await waitScoreReady(page);

    routeCtl.assertNoUnhandled();

    const scoreHidden = node.A.score?.gates && hardGateBlocksScore(node.A.score.gates);
    const nodeScore = node.snapshot.score;
  // T1.1 3b before (e7dbc6c): assert.equal(vm.decision.score, A.score.score) for every pin.
  // After: Guntur_centre and Kolleru hard-gate fail → hide score in VM while engine score remains for audit.
    if (scoreHidden || nodeScore == null) {
      await expect.poll(async () => readUiAssessment(page).then((u) => u.gauge), {
        timeout: 90_000,
        message: `${pin.id} gauge hidden`,
      }).toMatch(/^—/);
    } else {
      await expect.poll(async () => {
        const u = await readUiAssessment(page);
        const h1 = u.headline;
        if (/^Provisional\b/i.test(h1)) return null;
        return Number(u.gauge);
      }, {
        timeout: 120_000,
        message: `${pin.id} gauge vs Node+api-replay`,
      }).toBe(nodeScore);
    }

    const ui = await readUiAssessment(page);
    const outcome = node.A.decision?.feasibility?.outcome || node.snapshot.verdict;
    const expectedHeadline = outcome === 'Strong' ? 'Strong' : outcome;
    expect(ui.headline, `${pin.id} headline`).toBe(expectedHeadline);
  });
}