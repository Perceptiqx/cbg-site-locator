/**
 * PR T1 blocking browser checks (preview or local preview with bypass).
 * Live-parity: golden Pin A / centres vs visible Decision chip + score.
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';

const PREVIEW = process.env.PREVIEW_URL || '';

const HOLDOUTS = [
  { name: 'holdout-h01', q: '15.912,79.620' },
  { name: 'holdout-h02', q: '14.200,77.350' },
  { name: 'holdout-h03', q: '18.950,78.100' },
  { name: 'holdout-h04', q: '17.550,81.200' },
  { name: 'holdout-h05', q: '16.100,77.900' },
  { name: 'holdout-h06', q: '19.200,79.800' },
  { name: 'holdout-h07', q: '13.100,78.600' },
  { name: 'holdout-h08', q: '18.400,80.900' },
  { name: 'holdout-h09', q: '15.400,80.100' },
  { name: 'holdout-h10', q: '17.000,77.200' },
];

const CASES = [
  { name: 'pin-a', q: '16.875506,80.222448', expectScore: 87, forbidStrong: false, expectNumericScore: true },
  { name: 'guntur-centre', q: '16.3067,80.4365', forbidStrong: true, cityGate: true },
  { name: 'vijayawada-centre', q: '16.5062,80.6480', forbidStrong: true, cityGate: true },
  { name: 'warangal-centre', q: '17.9784,79.5941', forbidStrong: true, cityGate: true },
  { name: 'tirupati-centre', q: '13.6288,79.4192', forbidStrong: true, cityGate: true },
  { name: 'kolleru', q: '16.62,81.2', forbidStrong: false },
  { name: 'kondapalli', q: '16.668135,80.544983', forbidStrong: false },
  // T1.2 item 2: GW panel crash sites (must settle with zero page errors).
  { name: 'tz-gw-178900', q: '17.6500,78.9000', forbidStrong: false },
  { name: 'tz-gw-174312', q: '17.4312,79.1123', forbidStrong: false },
  { name: 'tz-gw-188271', q: '18.8210,78.7110', forbidStrong: false },
  ...HOLDOUTS.map(h => ({ ...h, forbidStrong: false })),
];

/** Wait for a settled decision state — not merely any digit on the page. */
async function waitDecisionReady(page, opts = {}) {
  const { outside = false, cityGate = false, expectNumericScore = false } = opts;
  await page.waitForFunction((o) => {
    const panel = document.getElementById('panel');
    const shell = document.querySelector('.m88-shell');
    const panelText = panel?.innerText || '';
    const shellText = shell?.innerText || '';
    if (o.outside) {
      return /outside coverage/i.test(shellText) || /outside coverage/i.test(panelText);
    }
    if (/Checking live sources/i.test(panelText) || /checking every source/i.test(panelText)) return false;
    const verdictEl = document.querySelector('[data-feature="decision-verdict"] h1');
    const verdict = verdictEl?.textContent?.trim() || '';
    if (o.cityGate) {
      return /Not feasible/i.test(verdict);
    }
    if (o.expectNumericScore) {
      const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num');
      const txt = (gauge?.textContent || '').trim();
      return /^\d+/.test(txt);
    }
    return !!document.querySelector('[data-feature="decision-verdict"]');
  }, { outside, cityGate, expectNumericScore }, { timeout: 180_000 });
}

async function assertScoreHiddenWhileGate(page) {
  const gaugeScore = (await page.locator('[data-feature="decision-gauge-score"] strong.m88-num').innerText()).trim();
  expect(gaugeScore).toMatch(/^—/);
  const peekScore = (await page.locator('.m88-peek-score').innerText()).trim();
  expect(peekScore).not.toMatch(/^\d/);
  const body = await page.locator('#panel.open').innerText();
  expect(body).not.toMatch(/Site · Strong/i);
}

async function openSite(page, q) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoDirectSite(page, PREVIEW, q);
}

for (const c of CASES) {
  test(`T1 blocking ${c.name}`, async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e?.message || e)));
    await openSite(page, c.q);
    await waitDecisionReady(page, {
      cityGate: !!c.cityGate,
      expectNumericScore: !!c.expectNumericScore,
    });
    await page.waitForFunction(
      () => (window.__cbgAtlas?.queryRenderedNapierHexCount?.() ?? 0) === 0,
      null,
      { timeout: 60_000 },
    );
    const napierHex = await page.evaluate(() => window.__cbgAtlas?.queryRenderedNapierHexCount?.() ?? 0);
    expect(napierHex).toBe(0);
    const body = await page.locator('#panel.open').innerText();
    if (c.forbidStrong) {
      expect(body).not.toMatch(/Site · Strong/i);
    }
    if (c.cityGate) {
      expect(body).toMatch(/Not feasible/i);
      expect(body).not.toMatch(/Not yet verified:/i);
      expect(body).toMatch(/\d+(\.\d+)?\s*(m|km)\b/i);
      await assertScoreHiddenWhileGate(page);
    }
    if (c.expectScore != null) {
      const gaugeScore = (await page.locator('[data-feature="decision-gauge-score"] strong.m88-num').innerText()).trim();
      expect(gaugeScore).toMatch(new RegExp(`^${c.expectScore}\\b`));
    }
    expect(pageErrors, `pageerror on ${c.name}: ${pageErrors.join(' | ')}`).toEqual([]);
  });
}

test('Mumbai outside — no site rings', async ({ page }) => {
  await openSite(page, '19.0760,72.8777');
  await waitDecisionReady(page, { outside: true });
  await page.waitForFunction(() => window.__atlas?.visible?._rings !== true, null, { timeout: 30_000 });
  const rings = await page.evaluate(() => {
    const map = window.__atlas?.map;
    if (!map?.getSource) return { feats: -1, visOn: null };
    let feats = 0;
    try {
      const raw = map.getSource('ov-rings')?._data;
      feats = raw?.features?.length ?? 0;
    } catch { /* */ }
    const visOn = window.__atlas?.visible?._rings === true;
    return { feats, visOn };
  });
  expect(rings.feats).toBe(0);
  expect(rings.visOn).toBe(false);
});