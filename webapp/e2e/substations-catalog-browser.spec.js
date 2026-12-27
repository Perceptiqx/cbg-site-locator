/**
 * Scoring path never calls loadSubstations(); catalogLead stays null (map layer may still fetch GeoJSON).
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';

test('catalogLead null after score (optional layer fetch ok)', async ({ page }) => {
  const subs = [];
  page.on('request', (req) => {
    if (/substations_ap_tg\.geojson/i.test(req.url())) subs.push(req.url());
  });
  const base = process.env.PREVIEW_URL || '';
  await gotoDirectSite(page, base, '16.875506,80.222448');
  await page.evaluate(() => { window.__ATLAS_DUMP_LIVE = true; });
  await page.waitForFunction(() => {
    const p = window.__atlas?._lastScored?.estimate?.power;
    return p && (p.lead?.d != null || p.status === 'unknown');
  }, null, { timeout: 180_000 });
  const snap = await page.evaluate(() => {
    const p = window.__atlas?._lastScored?.estimate?.power;
    return {
      catalogLead: p?.catalogLead ?? null,
      leadKm: p?.lead?.d ?? null,
      optionStraight: p?.option?.straightKm ?? null,
    };
  });
  expect(snap.catalogLead).toBeNull();
  expect(snap.optionStraight).toBeTruthy();
  expect(snap.leadKm).toBe(snap.optionStraight);
});