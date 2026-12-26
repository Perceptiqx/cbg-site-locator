/**
 * T1.1 3c — built app + recorded (fixture) API responses vs Node GOLDEN_PARITY.
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';
import { installGoldenFixtureRoutes, loadGoldenFixture } from './helpers/golden-fixture-routes.js';
import { GOLDEN_PARITY } from '../test/helpers/golden-parity-expect.js';

const PINS = [
  { id: 'A', q: '16.875506,80.222448' },
  { id: 'Guntur_centre', q: '16.3067,80.4365' },
  { id: 'Kolleru', q: '16.62,81.2' },
  { id: 'Kondapalli', q: '16.668135,80.544983' },
];

async function waitSettled(page, { needGauge = false } = {}) {
  await page.waitForFunction((needScore) => {
    const body = document.getElementById('panel')?.innerText || '';
    if (/Checking live sources/i.test(body)) return false;
    const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
    if (needScore && !/^\d+/.test(gauge)) return false;
    return /Strong|Feasible|Not feasible|Not yet verified/i.test(body) || /^\d+/.test(gauge);
  }, needGauge, { timeout: 180_000 });
}

for (const pin of PINS) {
  test(`live-parity fixture replay ${pin.id}`, async ({ page }) => {
    const fix = loadGoldenFixture(pin.id);
    const exp = GOLDEN_PARITY[pin.id];
    await installGoldenFixtureRoutes(page, fix);
    await gotoDirectSite(page, process.env.PREVIEW_URL || '', pin.q);
    await waitSettled(page, { needGauge: exp.vmScore != null });
    const body = await page.locator('#panel.open').innerText();
    if (exp.vmScore != null) {
      const gauge = (await page.locator('[data-feature="decision-gauge-score"] strong.m88-num').innerText()).trim();
      expect(gauge, `${pin.id} gauge`).toMatch(new RegExp(`^${exp.score}\\b`));
      expect(body).toMatch(new RegExp(`\\b${exp.score}\\b`));
    } else {
      expect(body).not.toMatch(new RegExp(`\\b${exp.score}\\b`));
    }
    expect(body).toMatch(new RegExp(exp.verdict.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').split(' ').join('|'), 'i'));
    if (exp.verdict === 'Strong') expect(body).toMatch(/Site · Strong|Strong/i);
    if (exp.verdict === 'Not feasible') expect(body).toMatch(/Not feasible/i);
  });
}