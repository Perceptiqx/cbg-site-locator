#!/usr/bin/env node
/**
 * Live preview loads: score, parts, per-source status/error/duration from Performance API.
 * PREVIEW_URL from env only (never log full URL).
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const preview = process.env.PREVIEW_URL || '';
if (!preview.includes('http')) {
  console.error('Set PREVIEW_URL (share link) in env');
  process.exit(1);
}
const origin = new URL(preview.split('?')[0]).origin;
const authQs = preview.includes('?') ? preview.slice(preview.indexOf('?')) : '';

const [, , pinId = 'Kondapalli', runs = '10'] = process.argv;
const PINS = {
  Kondapalli: { lat: 16.668135, lon: 80.544983 },
  A: { lat: 16.875506, lon: 80.222448 },
  Suryapet: { lat: 17.196635, lon: 79.608772 },
};
const pin = PINS[pinId] || { lat: +pinId.split(',')[0], lon: +pinId.split(',')[1] };

function maskUrl(u) {
  return u.replace(/_vercel_share=[^&]+/g, '_vercel_share=***');
}

async function readAssessment(page) {
  return page.evaluate(() => {
    const scored = window.__atlas?._lastScored;
    const headline = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim() || '';
    const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
    const parts = {};
    for (const row of document.querySelectorAll('[data-feature="decision-score-parts"] tbody tr')) {
      const name = row.querySelector('th')?.textContent?.trim();
      const score = row.querySelectorAll('td')[1]?.textContent?.trim();
      if (name) parts[name] = score;
    }
    const sources = [...document.querySelectorAll('.progress-sources span')].map((el) => ({
      label: (el.textContent || '').split(/\s{2,}/)[0]?.trim(),
      state: el.getAttribute('data-status'),
      small: el.querySelector('small')?.textContent?.trim(),
      title: el.getAttribute('title') || '',
    }));
    const power = scored?.estimate?.power?.lead;
    const catalog = scored?.estimate?.power?.options?.selected || scored?.estimate?.power;
    return {
      headline,
      gauge,
      parts,
      sources,
      waterEngineV: scored?.score?.parts?.water?.v,
      waterPart100: scored?.score?.parts?.water?.v != null ? Math.round(scored.score.parts.water.v * 100) : null,
      gwCategory: scored?.scoreInputs?.gwCat?.category || scored?.inputs?.gwCat?.category || scored?.estimate?.groundwater?.category,
      powerRoadKm: power?.roadKm ?? power?.d,
      powerLeadName: power?.name,
      catalogLeadRoadKm: catalog?.roadKm ?? catalog?.routeKm,
      siteScoreRaw: scored?.score?.score,
      errGwCategory: window.__atlas?._lastLive?.err?.gwCategory || null,
    };
  });
}

function waterfallFromPerformance(entries, navStart = 0) {
  return entries
    .filter((e) => /\/api\/|\/data\//.test(e.name))
    .map((e) => ({
      name: maskUrl(e.name).slice(0, 200),
      startMs: Math.round(e.startTime - navStart),
      endMs: Math.round(e.responseEnd - navStart),
      durationMs: Math.round(e.duration),
      transferSize: e.transferSize,
      responseStatus: e.responseStatus,
    }))
    .sort((a, b) => a.startMs - b.startMs);
}

function idleGapsOver1s(timeline, wallEndMs) {
  const events = [];
  for (const r of timeline) {
    events.push({ t: r.startMs, d: 1 });
    events.push({ t: r.endMs, d: -1 });
  }
  events.sort((a, b) => a.t - b.t || a.d - b.d);
  let active = 0;
  let last = 0;
  const gaps = [];
  for (const e of events) {
    if (active === 0 && e.t - last > 1000) gaps.push({ fromMs: last, toMs: e.t, gapMs: e.t - last });
    active += e.d;
    if (active === 0) last = e.t;
  }
  if (wallEndMs - last > 1000) gaps.push({ fromMs: last, toMs: wallEndMs, gapMs: wallEndMs - last });
  return gaps;
}

const browser = await chromium.launch();
const results = [];
for (let i = 0; i < +runs; i++) {
  const page = await browser.newPage();
  const url = `${origin}${authQs}${authQs ? '&' : '?'}site=${pin.lat},${pin.lon}`;
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.evaluate(() => { window.__ATLAS_DUMP_LIVE = true; });
  await page.locator('details summary', { hasText: 'Source progress' }).click({ timeout: 5000 }).catch(() => {});
  try {
    await page.waitForFunction(() => {
      const h = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent || '';
      const g = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
      return !/Checking live sources|Provisional|still loading/i.test(h) && (/^\d+$/.test(g) || /Not feasible|Not yet verified/i.test(h));
    }, null, { timeout: 300000 });
  } catch { /* partial */ }
  const perf = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const t0 = nav?.startTime ?? 0;
    return { navStart: t0, entries: performance.getEntriesByType('resource') };
  });
  const snap = await readAssessment(page);
  const wallMs = Date.now() - t0;
  const waterfall = waterfallFromPerformance(perf.entries, perf.navStart);
  results.push({
    run: i + 1,
    ms: wallMs,
    ...snap,
    waterfall: waterfall.slice(0, 80),
    idleGapsOver1s: idleGapsOver1s(waterfall, wallMs),
  });
  await page.close();
}
await browser.close();

const failureRates = {};
for (const r of results) {
  for (const s of r.sources || []) {
    const key = s.label || '?';
    if (!failureRates[key]) failureRates[key] = { ok: 0, fail: 0, states: {} };
    const fail = /unavailable|partial|skipped/i.test(s.state || '');
    failureRates[key][fail ? 'fail' : 'ok'] += 1;
    failureRates[key].states[s.state] = (failureRates[key].states[s.state] || 0) + 1;
  }
}

const out = {
  pinId,
  origin,
  runs: results.length,
  at: new Date().toISOString(),
  results,
  failureRates,
};
const outFile = path.join(HERE, 'data', `live-instrument-${pinId}-${Date.now()}.json`);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
console.log(JSON.stringify({ outFile, failureRates, scores: results.map((r) => ({ run: r.run, gauge: r.gauge, water: r.waterPart100, gwCat: r.gwCategory, errGwCategory: r.errGwCategory })) }, null, 2));