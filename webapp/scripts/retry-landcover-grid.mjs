#!/usr/bin/env node
/** Retry live /api/landcover?spatial=1 until body.grid exists (max 20). Updates api-replay when grid found. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPLAY = path.join(HERE, '../test/golden/fixtures/api-replay');
const IDS = ['A', 'Guntur_centre', 'Kolleru', 'Kondapalli'];
const MAX = 20;

const preview = process.env.PREVIEW_URL || '';
if (!preview.includes('http')) {
  console.error('Set PREVIEW_URL (share link with auth)');
  process.exit(1);
}
const origin = new URL(preview.split('?')[0]).origin;
const authQs = preview.includes('?') ? preview.slice(preview.indexOf('?')) : '';

async function fetchSpatial(page, lat, lon) {
  return page.evaluate(async ({ lat, lon, o }) => {
    const r = await fetch(`${o}/api/landcover?lat=${lat}&lon=${lon}&spatial=1`);
    const text = await r.text();
    let body;
    try { body = JSON.parse(text); } catch { body = { _parseError: text.slice(0, 80) }; }
    return { status: r.status, hasGrid: !!body?.grid?.data?.length, body };
  }, { lat, lon, o: origin });
}

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`${origin}${authQs}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
const report = { origin, tries: {}, updated: [] };
for (const id of IDS) {
  const rep = JSON.parse(fs.readFileSync(path.join(REPLAY, `${id}.json`), 'utf8'));
  let grid = null;
  let tries = 0;
  let lastErr = null;
  for (; tries < MAX; tries++) {
    const { status, hasGrid, body } = await fetchSpatial(page, rep.lat, rep.lon);
    if (body?._parseError) lastErr = body._parseError;
    if (hasGrid) {
      grid = body;
      break;
    }
    if (status === 401 || status === 403) lastErr = `HTTP ${status}`;
    await new Promise((r) => setTimeout(r, 800));
  }
  report.tries[id] = { attempts: tries + (grid ? 1 : 0), hasGrid: !!grid, lastErr };
  if (!grid) continue;
  const k = `GET /api/landcover?lat=${rep.lat}&lon=${rep.lon}&spatial=1`;
  const alt = [...rep.entries].find((e) => e.k.includes('spatial=1'));
  const key = alt?.k || k;
  const entry = { k: key, status: 200, body: grid };
  const rest = rep.entries.filter((e) => !e.k.includes('spatial=1'));
  rest.push(entry);
  rep.entries = rest;
  rep.recordedAt = new Date().toISOString();
  fs.writeFileSync(path.join(REPLAY, `${id}.json`), JSON.stringify(rep));
  report.updated.push(id);
}
await browser.close();
console.log(JSON.stringify(report, null, 2));
if (Object.values(report.tries).some((t) => !t.hasGrid)) process.exit(1);