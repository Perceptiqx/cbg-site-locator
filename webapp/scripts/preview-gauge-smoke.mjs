#!/usr/bin/env node
import { chromium } from 'playwright';
import { gotoDirectSite } from '../e2e/direct-site-entry.js';
import { waitAssessmentSettled } from '../e2e/helpers/wait-assessment-settled.js';

const shareBase = process.argv[2];
if (!shareBase) {
  console.error('Usage: node scripts/preview-gauge-smoke.mjs <shareable-preview-url>');
  process.exit(2);
}

const PINS = [
  { id: 'A', q: '16.875506,80.222448' },
  { id: 'Kondapalli', q: '16.668135,80.544983' },
];

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
const out = [];

for (const pin of PINS) {
  const t0 = Date.now();
  const base = new URL(shareBase);
  base.searchParams.delete('site');
  base.searchParams.delete('lat');
  base.searchParams.delete('lon');
  await gotoDirectSite(page, base.toString(), pin.q);
  if (/Login/i.test(await page.title())) {
    console.error('blocked by Vercel login');
    process.exit(2);
  }
  const build = await page.locator('#app-build').innerText().catch(() => '');
  const settle = await waitAssessmentSettled(page, { timeout: 180_000, navStartMs: t0 });
  const gauge = (await page.locator('[data-feature="decision-gauge-score"] strong.m88-num').innerText().catch(() => '')).trim();
  const verdict = (await page.locator('[data-feature="decision-verdict"] h1').innerText().catch(() => '')).trim();
  out.push({ id: pin.id, build, gauge, verdict, settle });
  if (!/^\d+$/.test(gauge)) {
    console.error(JSON.stringify(out, null, 2));
    process.exit(1);
  }
}

console.log(JSON.stringify(out, null, 2));
await browser.close();