#!/usr/bin/env node
/**
 * Record /api/* and gw wells snapshot responses while opening a pin (settled verdict).
 * PREVIEW_URL may include ephemeral share query; never written to disk.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { installSameOriginBypass } from '../e2e/preview-bypass.js';

const preview = process.env.PREVIEW_URL || '';
const [, , label = 'deploy', coords = '16.875506,80.222448', runs = '3'] = process.argv;
if (!preview) {
  console.error('PREVIEW_URL required');
  process.exit(1);
}
const nRuns = Math.max(1, +runs || 3);
const origin = new URL(preview.split('?')[0]).origin;
const authQs = preview.includes('?') ? preview.slice(preview.indexOf('?')) : '';

function siteUrl() {
  return `${origin}${authQs}${authQs ? '&' : '?'}site=${coords}`;
}

async function waitSettled(page) {
  await page.waitForFunction(() => {
    const h1 = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim() || '';
    const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
    if (/Checking live sources|Confirming location/i.test(h1)) return false;
    if (/^Provisional\b/i.test(h1)) return false;
    if (/still loading|Road routes|Industries/i.test(h1)) return false;
    return /^\d+$/.test(gauge) && h1.length > 3;
  }, null, { timeout: 300_000 });
}

async function readScore(page) {
  return page.evaluate(() => {
    const headline = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim() || '';
    const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
    const parts = {};
    for (const row of document.querySelectorAll('[data-feature="decision-score-parts"] tbody tr')) {
      const name = row.querySelector('th[scope="row"]')?.textContent?.trim();
      const score = row.querySelectorAll('td')[1]?.textContent?.trim();
      if (name && score) parts[name] = score;
    }
    return { headline, gauge, parts };
  });
}

const outRoot = path.join(process.cwd(), 'test-results', 'pin-api-capture', label.replace(/[^\w.-]+/g, '_'));
fs.mkdirSync(outRoot, { recursive: true });

const summary = [];

for (let run = 1; run <= nRuns; run++) {
  const entries = [];
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await installSameOriginBypass(page, origin);
  page.on('response', async (res) => {
    try {
      const url = res.url();
      if (!url.startsWith(origin)) return;
      const p = url.slice(origin.length).split('?')[0];
      if (!/^\/(api\/|data\/snapshots\/gw_wells)/.test(p)) return;
      const ct = res.headers()['content-type'] || '';
      if (!/json/i.test(ct) && !p.endsWith('.json')) return;
      const body = await res.text();
      if (body.length > 25e6) return;
      entries.push({
        k: `${res.request().method()} ${url.replace(origin, '')}`,
        status: res.status(),
        body: JSON.parse(body),
      });
    } catch { /* skip */ }
  });
  await page.goto(siteUrl(), { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await waitSettled(page);
  const score = await readScore(page);
  await browser.close();
  const runDir = path.join(outRoot, `run-${run}`);
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, 'entries.json'), JSON.stringify(entries));
  fs.writeFileSync(path.join(runDir, 'score.json'), JSON.stringify({ ...score, run, label, coords, previewOrigin: origin }, null, 2));
  summary.push({ run, ...score, apiCount: entries.length });
  console.log(JSON.stringify({ run, gauge: score.gauge, headline: score.headline, apiCount: entries.length }));
}

fs.writeFileSync(path.join(outRoot, 'summary.json'), JSON.stringify({ label, coords, previewOrigin: origin, nRuns, runs: summary }, null, 2));
console.log('wrote', outRoot);