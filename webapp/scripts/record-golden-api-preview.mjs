#!/usr/bin/env node
/**
 * Record raw /api/* responses from a live Vercel preview (?site=) into api-replay JSON.
 * Usage:
 *   PREVIEW_URL='https://…vercel.app' node scripts/record-golden-api-preview.mjs A Kondapalli
 *   (Use VERCEL_AUTOMATION_BYPASS_SECRET via preview-bypass; never commit share URLs.)
 *
 * One-off capture; commit the JSON. CI does not refresh these files.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { installSameOriginBypass } from '../e2e/preview-bypass.js';
import { compactReplayBody, previewOriginFromEnv } from './compact-api-replay-body.mjs';
import { cacheCoordParams } from '../src/lib/cache-coords.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, '../test/golden/fixtures');
const OUT = path.join(FIXTURES, 'api-replay');
const preview = process.env.PREVIEW_URL;
const [, , ...ids] = process.argv;

if (!preview) {
  console.error('Set PREVIEW_URL (share-authenticated preview base, no trailing ?site=)');
  process.exit(1);
}
if (!ids.length) {
  console.error('Pass fixture ids, e.g. A Kondapalli');
  process.exit(1);
}

function requestKey(method, url) {
  const u = new URL(url);
  const q = [...u.searchParams.entries()].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const qs = q.map(([k, v]) => `${k}=${v}`).join('&');
  return `${method} ${u.pathname}${qs ? `?${qs}` : ''}`;
}

async function recordPin(id) {
  const fix = JSON.parse(fs.readFileSync(path.join(FIXTURES, `${id}.json`), 'utf8'));
  const base = previewOriginFromEnv(preview) || preview.replace(/\/?$/, '').split('?')[0];
  const url = `${base}/?site=${fix.lat},${fix.lon}`;
  const entries = new Map();

  const browser = await chromium.launch();
  const page = await browser.newPage();
  await installSameOriginBypass(page);
  page.on('response', async (res) => {
    const req = res.request();
    if (!req.url().includes('/api/')) return;
    if (req.url().includes('/api/research')) return;
    let raw;
    try {
      raw = await res.json();
    } catch {
      return;
    }
    const k = requestKey(req.method(), req.url());
    const body = compactReplayBody(k, raw);
    if (body != null) entries.set(k, { k, status: res.status(), body });
  });

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await page.waitForTimeout(120_000);
  const { lat, lon } = cacheCoordParams([fix.lon, fix.lat]);
  const osmQs = `lat=${lat}&lon=${lon}&parts=power,places,industry,water,roads`;
  const osmRes = await page.request.get(`${base}/api/osm?${osmQs}`);
  if (osmRes.ok()) {
    const k = requestKey('GET', `${base}/api/osm?${osmQs}`);
    const ob = compactReplayBody(k, await osmRes.json());
    if (ob) entries.set(k, { k, status: osmRes.status(), body: ob });
  }
  await browser.close();

  const recordedAt = new Date().toISOString();
  const out = {
    id,
    lat: fix.lat,
    lon: fix.lon,
    previewOrigin: base,
    recordedAt,
    entries: [...entries.values()].sort((a, b) => a.k.localeCompare(b.k)),
  };
  fs.mkdirSync(OUT, { recursive: true });
  const dest = path.join(OUT, `${id}.json`);
  fs.writeFileSync(dest, `${JSON.stringify(out)}\n`);
  console.log(`Wrote ${id} → ${dest} (${out.entries.length} api entries, ${recordedAt})`);
}

for (const id of ids) {
  await recordPin(id);
}