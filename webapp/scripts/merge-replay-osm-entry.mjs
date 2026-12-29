#!/usr/bin/env node
/** Merge a web_fetch_vercel_url JSON wrapper into api-replay for the main OSM parts URL. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cacheCoordParams } from '../src/lib/cache-coords.js';

const [, , id, wrapperPath] = process.argv;
if (!id || !wrapperPath) {
  console.error('Usage: node scripts/merge-replay-osm-entry.mjs A /path/to/web_fetch.json');
  process.exit(1);
}
const HERE = path.dirname(fileURLToPath(import.meta.url));
const fix = JSON.parse(fs.readFileSync(path.join(HERE, '../test/golden/fixtures', `${id}.json`), 'utf8'));
const { lat, lon } = cacheCoordParams([fix.lon, fix.lat]);
const parts = 'parts=industry,places,power,roads,water';
const k = `GET /api/osm?lat=${lat}&lon=${lon}&${parts}`;
const wrap = JSON.parse(fs.readFileSync(wrapperPath, 'utf8'));
const body = JSON.parse(wrap.text);
const replayPath = path.join(HERE, '../test/golden/fixtures/api-replay', `${id}.json`);
const data = JSON.parse(fs.readFileSync(replayPath, 'utf8'));
data.entries = data.entries.filter((e) => e.k !== k);
data.entries.push({ k, status: wrap.status || 200, body });
data.entries.sort((a, b) => a.k.localeCompare(b.k));
fs.writeFileSync(replayPath, JSON.stringify(data));
console.log(`Added ${k} to ${replayPath}`);