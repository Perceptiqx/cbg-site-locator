/**
 * PR T1 blocking browser checks (preview or local preview with bypass).
 * Live-parity: golden Pin A / centres vs visible Decision chip + score.
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';

const PREVIEW = process.env.PREVIEW_URL || '';

const CASES = [
  { name: 'pin-a', q: '16.875506,80.222448', expectScore: 87, forbidStrong: false },
  { name: 'guntur-centre', q: '16.3067,80.4365', forbidStrong: true },
  { name: 'vijayawada-centre', q: '16.5062,80.6480', forbidStrong: true },
  { name: 'kolleru', q: '16.62,81.2', forbidStrong: false },
  { name: 'kondapalli', q: '16.668135,80.544983', forbidStrong: false },
  // T1.2 item 2: GW panel crash sites (must settle with zero page errors).
  { name: 'tz-gw-178900', q: '17.6500,78.9000', forbidStrong: false },
  { name: 'tz-gw-174312', q: '17.4312,79.1123', forbidStrong: false },
  { name: 'tz-gw-188271', q: '18.8210,78.7110', forbidStrong: false },
];

async function waitDecisionReady(page) {
  await page.waitForFunction(() => {
    const view = document.querySelector('[data-analysis-view="decision"]');
    const root = view || document.querySelector('.m88-shell');
    const body = root?.textContent || document.getElementById('panel')?.textContent || '';
    if (/outside coverage|Andhra Pradesh and Telangana/i.test(body)) return true;
    if (/Checking live sources/i.test(body) || /checking every source/i.test(body)) return false;
    const gauge = document.querySelector('[data-feature="decision-gauge-score"]');
    const peek = document.querySelector('.m88-peek-score');
    const text = `${gauge?.textContent || ''} ${peek?.textContent || ''}`;
    return !!(gauge && /\d/.test(text));
  }, null, { timeout: 180_000 });
}

async function openSite(page, q) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoDirectSite(page, PREVIEW, q);
}

for (const c of CASES) {
  test(`T1 blocking ${c.name}`, async ({ page }) => {
    test.skip(!PREVIEW, 'PREVIEW_URL required');
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e?.message || e)));
    await openSite(page, c.q);
    await waitDecisionReady(page);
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
      expect(body).toMatch(/Not yet verified:|Not feasible/i);
    }
    if (c.expectScore != null) {
      expect(body).toMatch(new RegExp(`\\b${c.expectScore}\\b`));
    }
    expect(pageErrors, `pageerror on ${c.name}: ${pageErrors.join(' | ')}`).toEqual([]);
  });
}

test('Mumbai outside — no site rings', async ({ page }) => {
  test.skip(!PREVIEW, 'PREVIEW_URL required');
  await openSite(page, '19.0760,72.8777');
  await page.waitForFunction(() => {
    const t = document.body.innerText || '';
    return /outside coverage|Andhra Pradesh and Telangana/i.test(t);
  }, null, { timeout: 30_000 });
  const rings = await page.evaluate(() => {
    const map = window.__atlas?.map;
    if (!map?.getSource) return -1;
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