#!/usr/bin/env node
/** Batch settled site harvest from PREVIEW_URL (share or origin; never log full URL). */
import { chromium } from 'playwright';
import { installSameOriginBypass } from '../e2e/preview-bypass.js';

const preview = process.env.PREVIEW_URL || '';
if (!preview) {
  console.error('Set PREVIEW_URL');
  process.exit(1);
}

function previewOrigin(raw) {
  try {
    return new URL(raw.split('?')[0]).origin;
  } catch {
    return raw.replace(/\/?$/, '').split('?')[0];
  }
}

const origin = previewOrigin(preview);
const authQs = preview.includes('?') ? preview.slice(preview.indexOf('?')) : '';

const PINS = JSON.parse(process.env.HARVEST_PINS_JSON || '[]');

async function readDecision(page) {
  return page.evaluate(() => {
    const headline = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim() || '';
    const reason = document.querySelector('[data-feature="decision-verdict"] p')?.textContent?.trim() || '';
    const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
    const margin = document.querySelector('.m88-peek-profit')?.textContent?.trim().replace(/\s+/g, ' ')
      || document.querySelector('[data-feature="decision-key-numbers"] .m88-tile-value')?.textContent?.trim() || '';
    const route = document.querySelector('[data-feature="decision-route-strip"]')?.textContent?.trim().replace(/\s+/g, ' ').slice(0, 240) || '';
    const parts = {};
    const partsRoot = document.querySelector('[data-feature="decision-score-parts"]')
      || document.querySelector('[data-feature="decision-parts"]');
    for (const row of (partsRoot?.querySelectorAll('tbody tr') || [])) {
      const name = row.querySelector('th[scope="row"]')?.textContent?.trim();
      const cells = [...row.querySelectorAll('td')].map((td) => td.textContent?.trim() || '');
      if (name && cells[1]) parts[name] = cells[1];
    }
    return { verdict: headline, reason, score: gauge, margin, route, parts };
  });
}

async function waitSettled(page) {
  await page.waitForFunction(() => {
    const h1 = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim() || '';
    const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
    if (/Checking live sources|Confirming location/i.test(h1)) return false;
    if (/^Provisional\b/i.test(h1)) return false;
    if (/still loading|Road routes|Industries/i.test(h1)) return false;
    const scoreReady = /^\d+$/.test(gauge) || gauge.startsWith('—');
    return h1.length > 3 && (scoreReady || /Not feasible|Outside coverage|Feasible with conditions/i.test(h1));
  }, null, { timeout: 300_000 });
}

const browser = await chromium.launch();
const page = await browser.newPage();
await installSameOriginBypass(page, origin);
const results = [];

for (const pin of PINS) {
  const { id, lat, lon } = pin;
  const url = `${origin}${authQs}${authQs ? '&' : '?'}site=${lat},${lon}`;
  const t0 = Date.now();
  let settled = false;
  let data = {};
  let error = null;
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await waitSettled(page);
    settled = true;
    data = await readDecision(page);
  } catch (e) {
    error = e?.message || String(e);
    try { data = await readDecision(page); } catch { /* partial */ }
  }
  results.push({
    id,
    lat,
    lon,
    settled,
    settleMs: Date.now() - t0,
    error,
    ...data,
  });
}

await browser.close();
console.log(JSON.stringify({ previewOrigin: origin, harvestedAt: new Date().toISOString(), results }, null, 2));