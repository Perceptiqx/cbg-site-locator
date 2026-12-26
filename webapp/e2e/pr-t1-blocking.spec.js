/**
 * PR T1 blocking browser checks (preview or local preview with bypass).
 * Live-parity: golden Pin A / centres vs visible Decision chip + score.
 */
import { test, expect } from '@playwright/test';
import { installSameOriginBypass } from './preview-bypass.js';

const PREVIEW = process.env.PREVIEW_URL || '';

const CASES = [
  { name: 'pin-a', q: '16.875506,80.222448', expectScore: 87, forbidStrong: false },
  { name: 'guntur-centre', q: '16.3067,80.4365', forbidStrong: true },
  { name: 'vijayawada-centre', q: '16.5062,80.6480', forbidStrong: true },
  { name: 'kolleru', q: '16.62,81.2', forbidStrong: false },
  { name: 'kondapalli', q: '16.668135,80.544983', forbidStrong: false },
];

async function dismissWelcome(page) {
  const explore = page.locator('#btn-explore-map');
  if (await explore.isVisible().catch(() => false)) await explore.click();
  await page.locator('#welcome').waitFor({ state: 'hidden', timeout: 20_000 }).catch(() => {});
}

async function waitDecisionReady(page) {
  await page.waitForFunction(() => {
    const h = document.querySelector('.m88-shell h1, #decision-title')?.textContent?.trim() || '';
    if (!h || /checking live sources/i.test(h)) return false;
    return true;
  }, null, { timeout: 120_000 });
}

for (const c of CASES) {
  test(`T1 blocking ${c.name}`, async ({ page }) => {
    test.skip(!PREVIEW, 'PREVIEW_URL required');
    await installSameOriginBypass(page);
    const url = new URL(PREVIEW);
    url.searchParams.set('site', c.q);
    await page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.setViewportSize({ width: 1440, height: 900 });
    await dismissWelcome(page);
    await waitDecisionReady(page);
    await page.waitForFunction(
      () => (window.__cbgAtlas?.queryRenderedNapierHexCount?.() ?? 0) === 0,
      null,
      { timeout: 30_000 },
    ).catch(() => {});
    const napierHex = await page.evaluate(() => window.__cbgAtlas?.queryRenderedNapierHexCount?.() ?? 0);
    expect(napierHex).toBe(0);
    const body = await page.locator('.m88-shell').innerText();
    if (c.forbidStrong) {
      expect(body).not.toMatch(/Site · Strong/i);
      expect(body).toMatch(/Not yet verified:|Not feasible/i);
    }
    if (c.expectScore != null) {
      expect(body).toMatch(new RegExp(`\\b${c.expectScore}\\b`));
    }
  });
}

test('Mumbai outside — no site rings', async ({ page }) => {
  test.skip(!PREVIEW, 'PREVIEW_URL required');
  await installSameOriginBypass(page);
  const url = new URL(PREVIEW);
  url.searchParams.set('site', '19.0760,72.8777');
  await page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await dismissWelcome(page);
  await page.waitForTimeout(2500);
  const body = await page.locator('#panel, .m88-shell, body').innerText();
  expect(body).toMatch(/outside coverage|Andhra Pradesh and Telangana/i);
  const rings = await page.evaluate(() => {
    const map = window.__atlas?.map;
    if (!map?.getLayer) return 0;
    let n = 0;
    for (const id of ['ov-site-ring', 'ov-site-ring-label', 'ov-cascade-reach']) {
      try {
        if (map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none') n++;
      } catch { /* */ }
    }
    return n;
  });
  expect(rings).toBe(0);
});