#!/usr/bin/env node
/**
 * Re-fetch /api/landcover bodies for golden replay pins from PREVIEW_URL (share link in env only).
 * Writes grid-complete entries; copies prior grid:null bodies to api-replay-outage/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPLAY = path.join(HERE, '../test/golden/fixtures/api-replay');
const OUTAGE = path.join(HERE, '../test/golden/fixtures/api-replay-outage');
const IDS = ['A', 'Guntur_centre', 'Kolleru', 'Kondapalli'];
const preview = process.env.PREVIEW_URL || '';
if (!preview.includes('http')) {
  console.error('Set PREVIEW_URL');
  process.exit(1);
}

async function fetchLandcover(searchParams) {
  const u = new URL(preview);
  u.pathname = '/api/landcover';
  u.search = '';
  for (const [k, v] of Object.entries(searchParams)) u.searchParams.set(k, v);
  const r = await fetch(u.toString());
  const body = await r.json().catch(() => ({}));
  return { status: r.status, body };
}

for (const id of IDS) {
  const bag = JSON.parse(fs.readFileSync(path.join(REPLAY, `${id}.json`), 'utf8'));
  const lat = bag.lat;
  const lon = bag.lon;
  const keys = {
    land: `GET /api/landcover?lat=${lat}&lon=${lon}&spatial=1`,
    flood: `GET /api/landcover?kind=flood&lat=${lat}&lon=${lon}`,
    rain: `GET /api/landcover?kind=rain&lat=${lat}&lon=${lon}`,
  };
  for (const [kind, k] of Object.entries(keys)) {
    const old = bag.entries.find((e) => e.k === k);
    if (old?.body && old.body.grid == null && kind === 'land') {
      fs.mkdirSync(OUTAGE, { recursive: true });
      const op = path.join(OUTAGE, `${id}-landcover-spatial-null.json`);
      fs.writeFileSync(op, JSON.stringify({ id, recordedAt: old.body.checked_at, body: old.body }, null, 2));
    }
    const params = kind === 'land'
      ? { lat: String(lat), lon: String(lon), spatial: '1' }
      : { kind, lat: String(lat), lon: String(lon) };
    const { status, body } = await fetchLandcover(params);
    const entry = bag.entries.find((e) => e.k === k);
    if (entry) {
      entry.status = status;
      entry.body = body;
    } else {
      bag.entries.push({ k, status, body });
    }
    const hasGrid = !!body?.grid?.data;
    console.log(id, kind, status, hasGrid ? 'grid ok' : (body.providerFailures?.[0] || 'no grid'));
  }
  fs.writeFileSync(path.join(REPLAY, `${id}.json`), JSON.stringify(bag));
}
console.log('Replay landcover refreshed; outage copies under api-replay-outage/');