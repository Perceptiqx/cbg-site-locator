#!/usr/bin/env node
/** Record api-replay JSON for id:lat,lon pins (no golden fixture required). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { installSameOriginBypass } from '../e2e/preview-bypass.js';
import { compactReplayBody, previewOriginFromEnv } from './compact-api-replay-body.mjs';
import { waitAssessmentSettled } from '../e2e/helpers/wait-assessment-settled.js';
import { cacheCoordParams } from '../src/lib/cache-coords.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '../test/golden/fixtures/api-replay');
const preview = process.env.PREVIEW_URL;
const [, , ...specs] = process.argv;

if (!preview) {
  console.error('Set PREVIEW_URL');
  process.exit(1);
}
if (!specs.length) {
  console.error('Args: id:lat,lon  (e.g. H05:16.1,77.9)');
  process.exit(1);
}

function parseSpec(s) {
  const [id, rest] = s.split(':');
  const [lat, lon] = rest.split(',').map(Number);
  if (!id || !Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error(`Bad spec ${s}`);
  return { id, lat, lon };
}

function requestKey(method, url) {
  const u = new URL(url);
  const q = [...u.searchParams.entries()].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const qs = q.map(([k, v]) => `${k}=${v}`).join('&');
  return `${method} ${u.pathname}${qs ? `?${qs}` : ''}`;
}

const base = previewOriginFromEnv(preview) || preview.replace(/\/?$/, '').split('?')[0];
const authQs = preview.includes('?') ? preview.slice(preview.indexOf('?')) : '';

for (const spec of specs.map(parseSpec)) {
  const entries = new Map();
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await installSameOriginBypass(page);
  page.on('response', async (res) => {
    const req = res.request();
    if (!req.url().includes('/api/') || req.url().includes('/api/research')) return;
    let raw;
    try { raw = await res.json(); } catch { return; }
    const k = requestKey(req.method(), req.url());
    const body = compactReplayBody(k, raw);
    if (body != null) entries.set(k, { k, status: res.status(), body });
  });
  const url = `${base}${authQs}${authQs ? '&' : '?'}site=${spec.lat},${spec.lon}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await waitAssessmentSettled(page, { timeout: 300_000 }).catch(() => {});
  await page.waitForTimeout(5000);
  const { lat, lon } = cacheCoordParams([spec.lon, spec.lat]);
  const osmQs = `lat=${lat}&lon=${lon}&parts=power,places,industry,water,roads`;
  const osmRes = await page.request.get(`${base}/api/osm?${osmQs}`);
  if (osmRes.ok()) {
    const k = requestKey('GET', `${base}/api/osm?${osmQs}`);
    const ob = compactReplayBody(k, await osmRes.json());
    if (ob) entries.set(k, { k, status: osmRes.status(), body: ob });
  }
  await browser.close();
  const recordedAt = new Date().toISOString();
  const out = { id: spec.id, lat: spec.lat, lon: spec.lon, previewOrigin: base, recordedAt, entries: [...entries.values()].sort((a, b) => a.k.localeCompare(b.k)) };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${spec.id}.json`), `${JSON.stringify(out)}\n`);
  console.log(`Wrote ${spec.id} (${out.entries.length} entries)`);
}