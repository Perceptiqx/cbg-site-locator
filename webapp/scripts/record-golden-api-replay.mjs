/**
 * Build compact /api/* replay bags from golden fixtures (no live network; OSM stays bounded).
 * Writes test/golden/fixtures/api-replay/<id>.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, '../test/golden/fixtures');
const OUT = path.join(FIXTURES, 'api-replay');
const IDS = ['A', 'Guntur_centre', 'Kolleru', 'Kondapalli'];

function key(method, url) {
  const u = new URL(url, 'http://local');
  const q = [...u.searchParams.entries()].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const qs = q.map(([k, v]) => `${k}=${v}`).join('&');
  return `${method} ${u.pathname}${qs ? `?${qs}` : ''}`;
}

function recordPin(id) {
  const fix = JSON.parse(fs.readFileSync(path.join(FIXTURES, `${id}.json`), 'utf8'));
  const { lat, lon } = fix;
  const L = fix.live || {};
  const state = L.place?.state || '';
  const district = L.place?.district || '';
  const entries = [];
  const add = (method, url, body, status = 200) => {
    entries.push({ k: key(method, url), status, body });
  };

  add('GET', `http://local/api/place?lat=${lat}&lon=${lon}`, L.place || {});
  const mandalBody = {
    mandal: L.place?.mandal,
    state: L.place?.state,
    category: L.gw?.category || null,
    partial: false,
  };
  add('GET', `http://local/api/place?kind=mandal&lat=${lat}&lon=${lon}`, mandalBody);
  add('GET', `http://local/api/landcover?lat=${lat}&lon=${lon}`, L.land || {});
  add('GET', `http://local/api/landcover?lat=${lat}&lon=${lon}&kind=flood`, L.flood || { occurrencePct: 0 });
  add('GET', `http://local/api/landcover?lat=${lat}&lon=${lon}&kind=rain`, L.rain || L.weather || {});
  add('GET', `http://local/api/groundwater?lat=${lat}&lon=${lon}`, {
    category: L.gw?.category,
    stations: L.gw?.stations || [],
    wells: L.gw?.wells || [],
    partial: L.gw?.partial,
  });
  add('GET', `http://local/api/osm?lat=${lat}&lon=${lon}`, L.osm || { parts: {} });
  add('GET', `http://local/api/osm?lat=${lat}&lon=${lon}&parts=livestock`, {
    ...(L.osm || {}),
    parts: { ...(L.osm?.parts || {}), livestock: L.livestock || L.osm?.livestock },
  });
  add('GET', `http://local/api/soil?lat=${lat}&lon=${lon}`, L.soil || {});
  add('GET', `http://local/api/industries?lat=${lat}&lon=${lon}&r=50&state=${encodeURIComponent(state)}&district=${encodeURIComponent(district)}`, {
    records: L.industries?.records || [],
    sources: L.industries?.sources || [],
    summary: L.industries?.summary || { mapped: 0 },
  });
  add('GET', `http://local/api/industries?lat=${lat}&lon=${lon}&r=50&kind=utilities`, {
    substations: L.utilities?.substations || [],
    lines: L.utilities?.lines || [],
    gas: L.utilities?.gas || [],
    water: L.utilities?.water || [],
    sources: L.utilities?.sources || [],
  });
  add('POST', 'http://local/api/routes', L.routes || { routes: [], checked_at: fix.recordedAt });

  const out = { id, lat, lon, recordedAt: new Date().toISOString(), entries };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${id}.json`), JSON.stringify(out));
  console.log(`Wrote ${id} (${(fs.statSync(path.join(OUT, `${id}.json`)).size / 1024).toFixed(1)} KiB)`);
}

for (const id of IDS) recordPin(id);