/**
 * Category pack + mandal tiles + GW API blocked → score still shown; water midpoint; source note.
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';
import { installGoldenFixtureRoutes } from './helpers/golden-fixture-routes.js';

test('gw category blocked: Kondapalli score with water 50 and source note', async ({ page }) => {
  await installGoldenFixtureRoutes(page, 'Kondapalli-exact');
  await page.route('**/*', async (route) => {
    const u = route.request().url();
    const blockPack = u.includes('/data/gw_category_ap_tg.json');
    const blockTiles = u.includes('/data/grids/mandals/');
    const blockGwApi = u.includes('/api/groundwater');
    if (blockPack || blockTiles || blockGwApi) {
      return route.fulfill({
        status: 504,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'groundwater category blocked for test' }),
      });
    }
    return route.continue();
  });
  const base = process.env.PREVIEW_URL || '';
  await gotoDirectSite(page, base, '16.668135,80.544983');
  await page.evaluate(() => { window.__ATLAS_DUMP_LIVE = true; });
  await expect(page.locator('[data-feature="decision-verdict"]')).toContainText(
    /Groundwater category unavailable/i,
    { timeout: 180_000 },
  );
  await expect(page.locator('[data-feature="decision-gauge-score"] strong.m88-num')).toHaveText(/^\d+$/, { timeout: 30_000 });
  const snap = await page.evaluate(() => {
    const scored = window.__atlas?._lastScored;
    return {
      water100: scored?.score?.parts?.water?.v != null ? Math.round(scored.score.parts.water.v * 100) : null,
      score: scored?.score?.score,
      errGw: window.__atlas?._lastLive?.err?.gwCategory || null,
    };
  });
  expect(snap.errGw).toBeTruthy();
  expect(snap.water100).toBe(50);
  expect(snap.score).toBeLessThanOrEqual(88);
});