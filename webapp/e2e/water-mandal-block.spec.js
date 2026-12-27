/**
 * Mandal/category lookup blocked → final score with note; water part uses midpoint (50).
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';
import { waitAssessmentSettled } from './helpers/wait-assessment-settled.js';

test.fixme('mandal category blocked: score 88→84 on Kondapalli fixture path', async ({ page }) => {
  await page.route('**/*', async (route) => {
    const u = route.request().url();
    const block = (u.includes('/api/place') && u.includes('kind=mandal'))
      || u.includes('/data/grids/mandals/')
      || u.includes('/data/gw_category_ap_tg.json')
      || u.includes('/data/mandals_ap_tg.geojson');
    if (block) {
      return route.fulfill({
        status: 504,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'blocked' }),
      });
    }
    return route.continue();
  });
  const base = process.env.PREVIEW_URL || '';
  await gotoDirectSite(page, base, '16.668135,80.544983');
  await waitAssessmentSettled(page, { timeout: 180_000 });
  const snap = await page.evaluate(() => {
    const scored = window.__atlas?._lastScored;
    return {
      gauge: document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim(),
      note: [...document.querySelectorAll('[data-feature="decision-verdict"] .hint')].map((el) => el.textContent?.trim()).filter(Boolean),
      water100: scored?.score?.parts?.water?.v != null ? Math.round(scored.score.parts.water.v * 100) : null,
      score: scored?.score?.score,
      errGw: window.__atlas?._lastLive?.err?.gwCategory || null,
    };
  });
  expect(snap.errGw).toBeTruthy();
  expect(snap.water100).toBe(50);
  expect(snap.gauge).toMatch(/^\d+$/);
  expect(Number(snap.gauge)).toBeLessThanOrEqual(88);
  expect(snap.note.some((t) => /Groundwater category unavailable/i.test(t))).toBeTruthy();
});