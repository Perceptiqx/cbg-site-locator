#!/usr/bin/env node
/**
 * Harvest settled verdict/score/parts from a live preview (?site=).
 * Auth: VERCEL_AUTOMATION_BYPASS_SECRET (preferred) or ephemeral PREVIEW_URL share query (never logged).
 */
import { chromium } from 'playwright';
import { installSameOriginBypass } from '../e2e/preview-bypass.js';
import { waitAssessmentSettled } from '../e2e/helpers/wait-assessment-settled.js';

const preview = process.env.PREVIEW_URL || '';
const [, , label = 'pin', coords = '16.875506,80.222448'] = process.argv;
if (!preview && !process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
  console.error('Set PREVIEW_URL (origin or share) or VERCEL_AUTOMATION_BYPASS_SECRET');
  process.exit(1);
}

function previewOrigin(raw) {
  try {
    const u = new URL(raw.split('?')[0]);
    return u.origin;
  } catch {
    return raw.replace(/\/?$/, '').split('?')[0];
  }
}

const origin = previewOrigin(preview || 'https://placeholder.local');
const authQs = preview.includes('?') ? preview.slice(preview.indexOf('?')) : '';
const url = `${origin}${authQs}${authQs ? '&' : '?'}site=${coords}`;

async function readDecision(page) {
  return page.evaluate(() => {
    const headline = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim() || '';
    const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
    const parts = {};
    const partsRoot = document.querySelector('[data-feature="decision-score-parts"]')
      || document.querySelector('[data-feature="decision-parts"]');
    for (const row of (partsRoot?.querySelectorAll('tbody tr') || [])) {
      const name = row.querySelector('th[scope="row"]')?.textContent?.trim();
      const cells = [...row.querySelectorAll('td')].map((td) => td.textContent?.trim() || '');
      const weight = cells[0] || '';
      const score = cells[1] || '';
      if (name && score) parts[name] = score;
      if (name && weight) parts[`${name} (weight)`] = weight;
    }
    return { headline, gauge, parts };
  });
}

async function waitSettled(page) {
  await waitAssessmentSettled(page, { stableMs: 2000, timeout: 300_000 });
}

const browser = await chromium.launch();
const page = await browser.newPage();
await installSameOriginBypass(page, origin);
let settled = true;
let data;
try {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await waitSettled(page);
  data = await readDecision(page);
} catch (e) {
  settled = false;
  data = await readDecision(page);
  data.error = e?.message || String(e);
}
await browser.close();
console.log(JSON.stringify({
  label,
  coords,
  previewOrigin: origin,
  settled,
  harvestedAt: new Date().toISOString(),
  ...data,
}, null, 2));