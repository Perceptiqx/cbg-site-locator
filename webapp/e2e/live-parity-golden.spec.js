/**
 * T1.1 3c — built app + recorded /api replay + committed OB tiles vs Node (same replay stack).
 * GOLDEN_PARITY (fixture-only) stays frozen; REPLAY_PARITY documents Node api-replay targets.
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';
import { installGoldenFixtureRoutes } from './helpers/golden-fixture-routes.js';
import { waitAssessmentSettled } from './helpers/wait-assessment-settled.js';
import { evaluateGoldenWithApiReplay } from '../test/helpers/golden-eval-api-replay.mjs';
import { hardGateBlocksScore } from '../src/sitescore.js';
import { REPLAY_PARITY } from '../test/helpers/golden-parity-expect.js';

const PINS = [
  { id: 'A', q: '16.875506,80.222448' },
  { id: 'Guntur_centre', q: '16.3067,80.4365' },
  { id: 'Kolleru', q: '16.62,81.2' },
  { id: 'Kondapalli', q: '16.668135,80.544983' },
];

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
    const replayExpect = REPLAY_PARITY[pin.id];

    const routeCtl = await installGoldenFixtureRoutes(page, pin.id);
    await gotoDirectSite(page, process.env.PREVIEW_URL || '', pin.q);
    await waitAssessmentSettled(page);

    routeCtl.assertNoUnhandled();

    const ui = await readUiAssessment(page);
    const scoreHidden = node.A.score?.gates && hardGateBlocksScore(node.A.score.gates);
    const nodeScore = node.snapshot.score;

    if (scoreHidden || nodeScore == null) {
      expect(ui.gauge, `${pin.id} gauge hidden`).toMatch(/^—/);
    } else {
      expect(Number(ui.gauge), `${pin.id} gauge vs Node+api-replay`).toBe(nodeScore);
    }

    const outcome = node.A.decision?.feasibility?.outcome || node.snapshot.verdict;
    const expectedHeadline = outcome === 'Strong' ? 'Strong' : outcome;
    expect(ui.headline, `${pin.id} headline`).toBe(expectedHeadline);

    if (replayExpect && nodeScore != null && !scoreHidden) {
      expect(nodeScore, `${pin.id} Node vs REPLAY_PARITY anchor`).toBe(replayExpect.score);
    }
  });
}