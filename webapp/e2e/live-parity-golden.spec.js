/**
 * T1.1 3c — built app + recorded /api replay + committed OB tiles vs Node + GOLDEN_PARITY.
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';
import { installGoldenFixtureRoutes, loadGoldenFixture } from './helpers/golden-fixture-routes.js';
import { GOLDEN_PARITY, partScores100 } from '../test/helpers/golden-parity-expect.js';
import { evaluateGoldenWithCommittedTiles } from '../test/helpers/golden-eval-committed-tiles.mjs';
import { hardGateBlocksScore } from '../src/sitescore.js';

const PINS = [
  { id: 'A', q: '16.875506,80.222448' },
  { id: 'Guntur_centre', q: '16.3067,80.4365' },
  { id: 'Kolleru', q: '16.62,81.2' },
  { id: 'Kondapalli', q: '16.668135,80.544983' },
];

async function waitScoreReady(page) {
  await page.waitForFunction(() => {
    const h1 = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim() || '';
    if (/Checking live sources/i.test(h1)) return false;
    if (/Confirming location in Andhra Pradesh/i.test(h1)) return false;
    if (/could not be confirmed in Andhra Pradesh/i.test(h1)) return false;
    if (/^Provisional\b/i.test(h1)) return false;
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
    const exp = GOLDEN_PARITY[pin.id];
    const node = await evaluateGoldenWithCommittedTiles(pin.id);
    expect(node.snapshot.score, `${pin.id} Node+committed tiles vs GOLDEN_PARITY`).toBe(exp.score);

    const routeCtl = await installGoldenFixtureRoutes(page, pin.id);
    await gotoDirectSite(page, process.env.PREVIEW_URL || '', pin.q);
    await waitScoreReady(page);

    const ui = await readUiAssessment(page);
    routeCtl.assertNoUnhandled();

    const scoreHidden = node.A.score?.gates && hardGateBlocksScore(node.A.score.gates);
    if (exp.vmScore == null || scoreHidden) {
      expect(ui.gauge, `${pin.id} gauge hidden`).toMatch(/^—/);
    } else {
      expect(Number(ui.gauge), `${pin.id} gauge`).toBe(exp.vmScore);
    }

    const expectedHeadline = exp.verdict === 'Strong' ? 'Strong' : exp.verdict;
    expect(ui.headline, `${pin.id} headline`).toBe(expectedHeadline);

    const parts = partScores100(node.A.score.parts);
    expect(parts).toEqual(exp.parts100);
    expect(node.snapshot.marginKg).toBeCloseTo(exp.marginKg, 8);
    expect(node.snapshot.baseCover).toBeCloseTo(exp.baseCover, 2);
    expect(node.snapshot.badCover).toBeCloseTo(exp.badCover, 2);
    expect(node.snapshot.routeMode).toBe(exp.routeMode);
  });
}