#!/usr/bin/env node
/** Block mandal/category resolution on preview; read final site score + water part. */
import { chromium } from 'playwright';

const preview = process.env.PREVIEW_URL || '';
if (!preview.includes('http')) {
  console.error('Set PREVIEW_URL to deployment (e.g. 56dc3281 share link)');
  process.exit(1);
}
const origin = new URL(preview.split('?')[0]).origin;
const authQs = preview.includes('?') ? preview.slice(preview.indexOf('?')) : '';
const pin = { lat: 16.668135, lon: 80.544983, id: 'Kondapalli' };
const url = `${origin}${authQs}${authQs ? '&' : '?'}site=${pin.lat},${pin.lon}`;

const browser = await chromium.launch();
const page = await browser.newPage();
await page.route('**/*', async (route) => {
  const u = route.request().url();
  const blockMandal = u.includes('/api/place') && u.includes('kind=mandal');
  const blockTiles = u.includes('/data/grids/mandals/');
  const blockPack = u.includes('/data/gw_category_ap_tg.json') || u.includes('/data/mandals_ap_tg.geojson');
  if (blockMandal || blockTiles || blockPack) {
    return route.fulfill({
      status: 504,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'mandal/category lookup blocked for test' }),
    });
  }
  return route.continue();
});
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.evaluate(() => { window.__ATLAS_DUMP_LIVE = true; });
await page.waitForFunction(() => {
  const g = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
  const h = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent || '';
  return /^\d+$/.test(g) || /unavailable|midpoint/i.test(h);
}, null, { timeout: 300000 });

const snap = await page.evaluate(() => {
  const scored = window.__atlas?._lastScored;
  const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim();
  const waterRow = [...document.querySelectorAll('[data-feature="decision-score-parts"] tbody tr')].find((tr) => tr.querySelector('th')?.textContent?.includes('Water'));
  const note = document.querySelector('[data-feature="decision-verdict"] .hint')?.textContent?.trim();
  return {
    gauge,
    headline: document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim(),
    waterPart: waterRow?.querySelectorAll('td')[1]?.textContent?.trim(),
    waterEngineV: scored?.score?.parts?.water?.v,
    gwCategory: scored?.scoreInputs?.gwCat?.category,
    errGwCategory: window.__atlas?._lastLive?.err?.gwCategory,
    scoreSourceNote: note,
  };
});
await browser.close();
console.log(JSON.stringify({ pin: pin.id, deployment: origin, ...snap }, null, 2));