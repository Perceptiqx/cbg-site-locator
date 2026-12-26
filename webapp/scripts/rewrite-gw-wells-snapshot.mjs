#!/usr/bin/env node
/** Refresh gw_wells_ap_tg.json asOf from newest latest.t; strip persisted age_days (derived at load). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newestReadingIso, stripStoredAge } from '../src/lib/gw-snapshot-normalize.js';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/data/snapshots/gw_wells_ap_tg.json');
const raw = JSON.parse(fs.readFileSync(OUT, 'utf8'));
const asOf = newestReadingIso(raw.stations) || raw.asOf;
const out = {
  asOf,
  source: raw.source,
  harvest: raw.harvest,
  stations: (raw.stations || []).map(stripStoredAge),
};
fs.writeFileSync(OUT, JSON.stringify(out));
console.error(`Wrote ${out.stations.length} stations, asOf=${out.asOf} (age_days derived at load only)`);