#!/usr/bin/env node
/** Synthesize api-replay JSON from golden fixture live blobs when preview capture is unavailable. */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadFixture } from '../test/golden/load-fixture.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '../test/golden/fixtures/api-replay');
const index = JSON.parse(fs.readFileSync(path.join(HERE, '../test/golden/fixtures/index.json'), 'utf8')).pins;

function round2(n) {
  return (Math.round(n * 100) / 100).toFixed(2);
}

function synthEntries(fix) {
  const lat = round2(fix.lat);
  const lon = round2(fix.lon);
  const entries = [];
  const L = fix.live || {};
  if (L.place) {
    entries.push({ k: `GET /api/place?lat=${lat}&lon=${lon}`, status: 200, body: L.place });
  }
  if (L.gw) {
    entries.push({ k: `GET /api/groundwater?lat=${lat}&lon=${lon}&r=50&v=4`, status: 200, body: L.gw });
  }
  if (L.osm) {
    entries.push({
      k: `GET /api/osm?lat=${lat}&lon=${lon}&r=50`,
      status: 200,
      body: { fetched: L.osm.fetched || new Date().toISOString(), parts: L.osm.parts || {}, substations: L.osm.substations || [], lines: L.osm.lines || [], industries: L.osm.industries || [], places: L.osm.places || [], water: L.osm.water || [], roads: L.osm.roads || [] },
    });
  }
  if (L.land) {
    entries.push({ k: `GET /api/landcover?lat=${lat}&lon=${lon}&spatial=1`, status: 200, body: L.land });
  }
  if (L.flood) {
    entries.push({ k: `GET /api/landcover?lat=${lat}&lon=${lon}&kind=flood`, status: 200, body: L.flood });
  }
  if (L.rain) {
    entries.push({ k: `GET /api/landcover?lat=${lat}&lon=${lon}&kind=rain`, status: 200, body: L.rain });
  }
  if (L.soil) {
    entries.push({ k: `GET /api/soil?lat=${lat}&lon=${lon}`, status: 200, body: L.soil });
  }
  return entries;
}

const ids = process.argv.slice(2).length ? process.argv.slice(2) : index.map((p) => p.id);
for (const id of ids) {
  const dest = path.join(OUT, `${id}.json`);
  if (fs.existsSync(dest)) {
    console.error(`skip ${id} (exists)`);
    continue;
  }
  const fix = loadFixture(id);
  const replay = {
    id,
    lat: fix.lat,
    lon: fix.lon,
    recordedAt: new Date().toISOString(),
    source: 'golden-fixture-synth',
    entries: synthEntries(fix),
  };
  fs.writeFileSync(dest, JSON.stringify(replay));
  console.error(`wrote ${dest} (${replay.entries.length} entries)`);
}