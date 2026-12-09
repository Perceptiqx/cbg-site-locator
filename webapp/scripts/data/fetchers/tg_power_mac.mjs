#!/usr/bin/env node
/**
 * Model 8.6 §3 — Telangana power assets Mac fetcher scaffold.
 *
 * TG TRANSCO / TSSPDCL / TSNPDCL public GIS and feeder maps are session-driven
 * and commonly block cloud IPs. On a Mac:
 *
 *   1. Open the public GIS / asset list for substations and HT lines.
 *   2. Export or save GeoJSON / CSV with columns:
 *        name, kind (substation|line), voltage_kv, lon, lat, operator, sourceDate
 *   3. Run:
 *        node scripts/data/fetchers/tg_power_mac.mjs --in ~/Downloads/tg_power.json
 *
 * Writes public/data/snapshots/tg_power.json with step: live when rows exist,
 * otherwise keeps a dated empty scaffold (step: estimate) and never fabricates
 * voltages. AP power continues to use live APIIC WFS (api/_lib/industry-utilities.js).
 *
 * Gati Shakti layers remain disabled (gati_shakti.enabled = false).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(__dirname, '../../../public/data/snapshots/tg_power.json');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : '';
}

function emptyScaffold(notes = []) {
  return {
    asOf: new Date().toISOString(),
    snapshotDate: new Date().toISOString().slice(0, 10),
    source: 'Telangana DISCOM / TRANSCO public GIS (Mac harvest)',
    sourceUrl: 'https://www.tstransco.in/',
    step: 'estimate',
    state: 'Telangana',
    records: 0,
    substations: [],
    lines: [],
    gati_shakti: { enabled: false, layers: [] },
    notes: [
      'Cloud harvest blocked — run this script on a Mac with a browser export.',
      'Untagged voltages must stay estimate + DISCOM check; never invent kV.',
      ...notes,
    ],
  };
}

function main() {
  const input = arg('in');
  if (!input) {
    if (!fs.existsSync(OUT)) {
      fs.writeFileSync(OUT, `${JSON.stringify(emptyScaffold(['Scaffold written; no --in file yet.']), null, 1)}\n`);
      console.log('Wrote scaffold', OUT);
    } else {
      console.log('Existing', OUT, '— pass --in path.json to refresh from Mac export');
    }
    return;
  }
  const raw = JSON.parse(fs.readFileSync(path.resolve(input), 'utf8'));
  const rows = Array.isArray(raw) ? raw : (raw.substations || raw.records || raw.features || []);
  const substations = [], lines = [];
  for (const r of rows) {
    const p = r.properties || r;
    const kind = String(p.kind || p.type || '').toLowerCase();
    const lon = Number(p.lon ?? p.longitude ?? r.geometry?.coordinates?.[0]);
    const lat = Number(p.lat ?? p.latitude ?? r.geometry?.coordinates?.[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const voltage_kv = Number(p.voltage_kv ?? p.voltage);
    const row = {
      id: p.id || `tg:${substations.length + lines.length}`,
      name: p.name || p.substation || 'TG asset',
      kind: /line|feeder|ht/.test(kind) ? 'line' : 'substation',
      operator: p.operator || 'TG DISCOM',
      voltage_kv: Number.isFinite(voltage_kv) && voltage_kv > 0 ? voltage_kv : null,
      voltage_inferred: !(Number.isFinite(voltage_kv) && voltage_kv > 0),
      voltages_kv: Number.isFinite(voltage_kv) && voltage_kv > 0 ? [voltage_kv] : [],
      at: [lon, lat],
      source: 'TG Mac harvest',
      sourceDate: p.sourceDate || null,
      step: Number.isFinite(voltage_kv) && voltage_kv > 0 ? 'live' : 'estimate',
      discomCheck: !(Number.isFinite(voltage_kv) && voltage_kv > 0),
    };
    if (row.kind === 'line') lines.push(row); else substations.push(row);
  }
  const out = {
    asOf: new Date().toISOString(),
    snapshotDate: new Date().toISOString().slice(0, 10),
    source: 'Telangana DISCOM / TRANSCO public GIS (Mac harvest)',
    sourceUrl: 'https://www.tstransco.in/',
    step: substations.length || lines.length ? 'live' : 'estimate',
    state: 'Telangana',
    records: substations.length + lines.length,
    substations,
    lines,
    gati_shakti: { enabled: false, layers: [] },
    notes: [
      `${substations.length} substations, ${lines.length} lines from ${input}`,
      'Confirm untagged voltages with DISCOM feasibility letter before EPC.',
    ],
  };
  fs.writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
  console.log('Wrote', OUT, out.records, 'records');
}

main();
