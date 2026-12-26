#!/usr/bin/env node
/** Re-normalize committed gw_wells_ap_tg.json (asOf + age_days on every station). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeGwWellsPack, newestReadingIso } from '../src/lib/gw-snapshot-normalize.js';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/data/snapshots/gw_wells_ap_tg.json');
const raw = JSON.parse(fs.readFileSync(OUT, 'utf8'));
const pack = normalizeGwWellsPack(raw);
const withAge = pack.stations.filter((s) => s.latest && Number.isFinite(s.age_days)).length;
const out = {
  asOf: pack.asOf,
  source: raw.source,
  harvest: raw.harvest,
  stations: pack.stations.map((s) => {
    const { _normalized, _snapshotAgeDays, _snapshotStale, ...rest } = s;
    return rest;
  }),
};
fs.writeFileSync(OUT, JSON.stringify(out));
console.error(`Wrote ${out.stations.length} stations, asOf=${out.asOf}, age_days on ${withAge}/${out.stations.length}, newest=${newestReadingIso(out.stations)}`);