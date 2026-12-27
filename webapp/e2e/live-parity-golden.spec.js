/**
 * T1.1 3c — built app + recorded /api replay + committed OB tiles.
 * Asserts decision UI matches the in-browser evaluateSite() result (map analysis + replay), not offline Node replay.
 * GOLDEN_PARITY constants stay frozen until product owners pick baseline.
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';
import { installGoldenFixtureRoutes } from './helpers/golden-fixture-routes.js';
import { HARD_GATE_KINDS } from '../src/sitescore.js';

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

async function readBrowserEngine(page) {
  return page.evaluate(({ hardKinds }) => {
    const A = window.__atlas?._lastScored;
    const gates = A?.score?.gates || [];
    const blocked = gates.some((g) => hardKinds.includes(g.kind)
      && (g.status === 'pending' || g.status === 'fail' || g.ok === false));
    return {
      engineScore: blocked ? null : (A?.score?.score ?? null),
      outcome: A?.decision?.feasibility?.outcome || A?.decision?.investigate || null,
    };
  }, { hardKinds: [...HARD_GATE_KINDS] });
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
    const routeCtl = await installGoldenFixtureRoutes(page, pin.id);
    await gotoDirectSite(page, process.env.PREVIEW_URL || '', pin.q);
    await waitScoreReady(page);

    routeCtl.assertNoUnhandled();

    const engine = await readBrowserEngine(page);
    if (engine.engineScore == null) {
      await expect.poll(async () => readUiAssessment(page).then((u) => u.gauge), {
        timeout: 90_000,
        message: `${pin.id} gauge hidden`,
      }).toMatch(/^—/);
    } else {
      await expect.poll(async () => {
        const u = await readUiAssessment(page);
        if (/^Provisional\b/i.test(u.headline)) return null;
        return Number(u.gauge);
      }, {
        timeout: 120_000,
        message: `${pin.id} gauge vs in-browser engine`,
      }).toBe(engine.engineScore);
    }

    const ui = await readUiAssessment(page);
    const expectedHeadline = engine.outcome === 'Strong' ? 'Strong' : engine.outcome;
    expect(ui.headline, `${pin.id} headline`).toBe(expectedHeadline);
  });
}