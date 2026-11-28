#!/usr/bin/env node
// Fills blank lat/lon in ../data/feasibility/local_sources.csv using OpenStreetMap Nominatim.
// Run on your own machine (1 request per second, per Nominatim's usage policy):
//   npm run geocode
// Rows keep their `precision` column (village/town/district) so the map shows how exact each pin is.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const RESEARCH = path.resolve(process.env.RESEARCH_DIR || path.join(here, '..', '..'));
const FILE = path.join(RESEARCH, 'data', 'feasibility', 'local_sources.csv');

function parse(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.length > 1);
}
const out = v => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const rows = parse(fs.readFileSync(FILE, 'utf8').replace(/^﻿/, ''));
const head = rows[0], I = k => head.indexOf(k);
let filled = 0;
for (const r of rows.slice(1)) {
  if (r[I('lat')] && r[I('lon')]) continue;
  const q = r[I('place_query')].replace(/\(.*?\)/g, '').trim();
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(q)}`;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'cbg-siting-atlas/1.0 (research use)' } });
    const [hit] = await res.json();
    if (hit) { r[I('lat')] = (+hit.lat).toFixed(6); r[I('lon')] = (+hit.lon).toFixed(6); filled++; console.log('✓', q); }
    else console.log('✗ not found:', q);
  } catch (e) { console.log('✗', q, e.message); }
  await sleep(1100);
}
fs.writeFileSync(FILE, rows.map(r => r.map(out).join(',')).join('\n') + '\n');
console.log(`Filled ${filled} rows → ${FILE}\nNow run: npm run data`);
