#!/usr/bin/env node
/** Repeated live preview loads for Kondapalli gauge (no fixture routes). */
import { chromium } from 'playwright';
import { installSameOriginBypass } from '../e2e/preview-bypass.js';
import { waitAssessmentSettled } from '../e2e/helpers/wait-assessment-settled.js';

const preview = process.env.PREVIEW_URL;
const RUNS = Number(process.env.KONDAPALLI_RUNS || 20);
const coords = '16.668135,80.544983';
if (!preview) {
  console.error('PREVIEW_URL required');
  process.exit(1);
}
const base = preview.split('?')[0];
const qs = preview.includes('?') ? preview.slice(preview.indexOf('?')) : '';
const out = [];
for (let i = 0; i < RUNS; i++) {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await installSameOriginBypass(page);
  await page.goto(`${base}${qs}${qs ? '&' : '?'}site=${coords}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await waitAssessmentSettled(page, { timeout: 300000 });
  const snap = await page.evaluate(() => ({
    gauge: document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim(),
    water: document.querySelector('[data-feature="decision-gauge-water"] strong.m88-num')?.textContent?.trim(),
    gwNote: window.__atlas?._lastScored?.live?.gw?.category?.category ?? null,
    sources: window.__atlas?._lastSourceStates ?? null,
  }));
  out.push({ run: i + 1, ...snap });
  await browser.close();
}
const gauges = out.map((r) => Number(r.gauge));
console.log(JSON.stringify({ runs: RUNS, coords, gauges, any87: gauges.includes(87), unique: [...new Set(gauges)], results: out }, null, 2));