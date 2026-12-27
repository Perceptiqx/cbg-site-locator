#!/usr/bin/env node
/**
 * Kondapalli: repeated settled reads (score, parts, source rows). Uses PREVIEW_URL or local origin + bypass.
 * Output: JSON array per load.
 */
import { chromium } from 'playwright';
import { installSameOriginBypass } from '../e2e/preview-bypass.js';
import { installGoldenFixtureRoutes } from '../e2e/helpers/golden-fixture-routes.js';
import { waitAssessmentSettled } from '../e2e/helpers/wait-assessment-settled.js';

const RUNS = Number(process.env.KONDAPALLI_RUNS || 10);
const USE_FIXTURES = process.env.KONDAPALLI_FIXTURES !== '0';
const coords = '16.668135,80.544983';
const preview = process.env.PREVIEW_URL || 'http://127.0.0.1:4173';
const origin = preview.replace(/[?#].*/, '').replace(/\/$/, '');

async function readSnapshot(page) {
  return page.evaluate(() => {
    const headline = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim() || '';
    const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
    const parts = {};
    for (const row of document.querySelectorAll('[data-feature="decision-score-parts"] tbody tr')) {
      const name = row.querySelector('th')?.textContent?.trim();
      const score = row.querySelectorAll('td')[1]?.textContent?.trim();
      if (name && score) parts[name] = score;
    }
    const sources = [...document.querySelectorAll('.progress-sources span')].map((el) => ({
      label: el.textContent?.split(/\s{2,}/)[0]?.trim(),
      state: el.getAttribute('data-status'),
      small: el.querySelector('small')?.textContent?.trim(),
    }));
    const gaps = [...document.querySelectorAll('.progress-gaps li')].map((li) => li.textContent?.trim());
    const scored = window.__atlas?._lastScored;
    const waterEngine = scored?.score?.parts?.water?.v;
    const gwCat = scored?.inputs?.gwCat || scored?.scoreInputs?.groundwater?.category;
    return { headline, gauge, parts, sources, gaps, waterEngineV: waterEngine, gwCat };
  });
}

const browser = await chromium.launch();
const out = [];
for (let i = 0; i < RUNS; i += 1) {
  const page = await browser.newPage();
  await installSameOriginBypass(page, origin);
  if (USE_FIXTURES) await installGoldenFixtureRoutes(page, 'Kondapalli');
  const url = `${origin}/?site=${coords}`;
  const t0 = Date.now();
  let settled = false;
  let snap = {};
  let error = null;
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.evaluate(() => { window.__ATLAS_DUMP_LIVE = true; });
    await waitAssessmentSettled(page, { timeout: 300_000 });
    settled = true;
    await page.locator('details summary', { hasText: 'Source progress' }).click().catch(() => {});
    snap = await readSnapshot(page);
  } catch (e) {
    error = e?.message || String(e);
    try { snap = await readSnapshot(page); } catch { /* */ }
  }
  out.push({ run: i + 1, settled, ms: Date.now() - t0, error, ...snap });
  await page.close();
}
await browser.close();
console.log(JSON.stringify({ origin, runs: RUNS, useFixtures: USE_FIXTURES, results: out }, null, 2));