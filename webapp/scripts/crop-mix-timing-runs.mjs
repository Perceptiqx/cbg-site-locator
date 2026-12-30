#!/usr/bin/env node
/** 3 preview loads per pin: cropMix load ms + wall to numeric gauge. */
import { chromium } from 'playwright';
import { installSameOriginBypass } from '../e2e/preview-bypass.js';
import { waitAssessmentSettled } from '../e2e/helpers/wait-assessment-settled.js';

const preview = process.env.PREVIEW_URL;
const RUNS = Number(process.env.CROP_MIX_RUNS || 3);
const PINS = [
  { id: 'A', coords: '16.875506,80.222448' },
  { id: 'Kondapalli', coords: '16.668135,80.544983' },
  { id: 'nalgonda-sample', coords: '17.4312,79.1123' },
  { id: 'H05', coords: '16.1,77.9' },
];
if (!preview) { console.error('PREVIEW_URL required'); process.exit(1); }
const base = preview.split('?')[0];
const qs = preview.includes('?') ? preview.slice(preview.indexOf('?')) : '';

const out = [];
for (const pin of PINS) {
  for (let i = 0; i < RUNS; i++) {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await installSameOriginBypass(page);
    const t0 = Date.now();
    await page.goto(`${base}${qs}${qs ? '&' : '?'}site=${pin.coords}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await waitAssessmentSettled(page, { timeout: 300000 });
    const snap = await page.evaluate(() => ({
      gauge: document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim(),
      cropMixMs: window.__cropMixLoadMs ?? null,
      scored: window.__atlas?._lastScored?.score?.score ?? null,
    }));
    out.push({ pin: pin.id, run: i + 1, wallMs: Date.now() - t0, ...snap });
    await browser.close();
  }
}
console.log(JSON.stringify({ preview: base, runs: RUNS, results: out }, null, 2));