#!/usr/bin/env node
/**
 * Harvest settled verdict/score/parts from a live preview (?site=).
 * Usage: PREVIEW_URL='https://...share...' node scripts/harvest-live-pin-preview.mjs A 16.875506,80.222448
 */
import { chromium } from 'playwright';

const preview = process.env.PREVIEW_URL;
const [, , label = 'pin', coords = '16.875506,80.222448'] = process.argv;
if (!preview) {
  console.error('Set PREVIEW_URL to a share-authenticated preview base URL');
  process.exit(1);
}

const base = preview.replace(/\/?$/, '');
const url = `${base}/?site=${coords}`;

async function waitSettled(page) {
  await page.waitForFunction(() => {
    const h1 = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim() || '';
    const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
    if (/Checking live sources/i.test(h1)) return false;
    if (/Confirming location/i.test(h1)) return false;
  const scoreReady = /^\d+$/.test(gauge) || gauge.startsWith('—');
    if (/^Provisional\b/i.test(h1)) return scoreReady && !/Industries|Road routes/i.test(h1);
    return h1.length > 3 && (scoreReady || /Not feasible|Outside coverage/i.test(h1));
  }, null, { timeout: 300_000 });
}

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120_000 });
await waitSettled(page);
const data = await page.evaluate(() => {
  const headline = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim() || '';
  const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
  const parts = {};
  const partsRoot = document.querySelector('[data-feature="decision-score-parts"]')
    || document.querySelector('[data-feature="decision-parts"]');
  for (const row of (partsRoot?.querySelectorAll('tbody tr') || [])) {
    const name = row.querySelector('th[scope="row"]')?.textContent?.trim();
    const val = row.querySelector('td')?.textContent?.trim();
    if (name && val) parts[name] = val;
  }
  return { headline, gauge, parts };
});
await browser.close();
console.log(JSON.stringify({ label, coords, previewUrl: base, harvestedAt: new Date().toISOString(), ...data }, null, 2));