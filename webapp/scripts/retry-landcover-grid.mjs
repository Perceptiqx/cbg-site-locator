#!/usr/bin/env node
/** Retry live /api/landcover?spatial=1 until body.grid exists (max 20). Updates api-replay when grid found. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPLAY = path.join(HERE, '../test/golden/fixtures/api-replay');
const IDS = ['A', 'Guntur_centre', 'Kolleru', 'Kondapalli'];
const MAX = 20;

const base = process.env.PREVIEW_URL || process.env.ATLAS_ORIGIN || 'http://127.0.0.1:4173';
const origin = new URL(base.split('?')[0]).origin;

async function fetchSpatial(lat, lon) {
  const u = `${origin}/api/landcover?lat=${lat}&lon=${lon}&spatial=1`;
  const r = await fetch(u);
  const body = await r.json();
  return { status: r.status, body };
}

const report = { origin, tries: {}, updated: [] };
for (const id of IDS) {
  const rep = JSON.parse(fs.readFileSync(path.join(REPLAY, `${id}.json`), 'utf8'));
  let grid = null;
  let tries = 0;
  for (; tries < MAX; tries++) {
    const { body } = await fetchSpatial(rep.lat, rep.lon);
    if (body?.grid?.data?.length) {
      grid = body;
      break;
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  report.tries[id] = { attempts: tries + (grid ? 1 : 0), hasGrid: !!grid };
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
console.log(JSON.stringify(report, null, 2));
if (Object.values(report.tries).some((t) => !t.hasGrid)) process.exit(1);