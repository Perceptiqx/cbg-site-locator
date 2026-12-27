#!/usr/bin/env node
/** Pin A load: resource timeline from Performance API (start/end ms from navigation, gaps >1s idle). */
import { chromium } from 'playwright';

const preview = process.env.PREVIEW_URL || '';
if (!preview.includes('http')) {
  console.error('Set PREVIEW_URL');
  process.exit(1);
}
const origin = new URL(preview.split('?')[0]).origin;
const authQs = preview.includes('?') ? preview.slice(preview.indexOf('?')) : '';
const pin = { lat: 16.875506, lon: 80.222448 };
const url = `${origin}${authQs}${authQs ? '&' : '?'}site=${pin.lat},${pin.lon}`;

const browser = await chromium.launch();
const page = await browser.newPage();
const navStart = Date.now();
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.evaluate(() => { window.__ATLAS_DUMP_LIVE = true; });
await page.waitForFunction(() => {
  const g = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
  return /^\d+$/.test(g);
}, null, { timeout: 300000 });
const wallEnd = Date.now();

const perf = await page.evaluate(() => {
  const nav = performance.getEntriesByType('navigation')[0];
  const t0 = nav?.startTime ?? 0;
  const resources = performance.getEntriesByType('resource')
    .filter((e) => /\/api\/|\/data\//.test(e.name))
    .map((e) => ({
      name: e.name.split('/').slice(-2).join('/').slice(0, 120),
      startMs: Math.round(e.startTime - t0),
      endMs: Math.round(e.responseEnd - t0),
      durationMs: Math.round(e.duration),
    }))
    .sort((a, b) => a.startMs - b.startMs);
  return { navStartMs: t0, resources };
});

const totalMs = wallEnd - navStart;
const intervals = perf.resources.map((r) => ({ start: r.startMs, end: r.endMs, label: r.name }));
intervals.push({ start: 0, end: totalMs, label: '__wall__' });
const events = [];
for (const r of perf.resources) {
  events.push({ t: r.startMs, type: 'start', label: r.name });
  events.push({ t: r.endMs, type: 'end', label: r.name });
}
events.sort((a, b) => a.t - b.t || (a.type === 'end' ? -1 : 1));
let active = 0;
let lastT = 0;
const gaps = [];
for (const e of events) {
  if (e.type === 'start') {
    if (active === 0 && e.t - lastT > 1000) {
      gaps.push({ fromMs: lastT, toMs: e.t, gapMs: e.t - lastT });
    }
    active += 1;
  } else {
    active = Math.max(0, active - 1);
    if (active === 0) lastT = e.t;
  }
}
if (totalMs - lastT > 1000) gaps.push({ fromMs: lastT, toMs: totalMs, gapMs: totalMs - lastT });

const score = await page.evaluate(() => document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim());
await browser.close();

console.log(JSON.stringify({
  pin: 'A',
  wallClockMs: totalMs,
  score,
  requestCount: perf.resources.length,
  timeline: perf.resources,
  idleGapsOver1s: gaps,
}, null, 2));