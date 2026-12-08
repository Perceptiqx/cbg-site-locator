/**
 * Model 8.5 source health for three reference pins.
 * GET /api/health — offline-capable: reports snapshot ages + optional live probes (?live=1).
 * Fails (HTTP 503) when any critical source is older than cache (>7 days without snapshot).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { json } from './util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SNAP = path.resolve(__dirname, '../../public/data/snapshots');

export const REF_PINS = {
  A: { id: 'A', lat: 16.883371, lon: 80.249547, label: 'Near MLV-7 (injection corridor)' },
  B: { id: 'B', lat: 17.05, lon: 80.15, label: 'Khammam ≥20 km from injection (estimate pin)' },
  C: { id: 'C', lat: 16.75, lon: 80.55, label: 'NTR dry-upland deep GW (estimate pin)' },
};

const CRITICAL = [
  { id: 'gobardhan', file: 'gobardhan.json', maxDays: 30 },
  { id: 'apiic_utilities', file: 'apiic_utilities.json', maxDays: 30 },
  { id: 'ocmms', file: 'ocmms.json', maxDays: 30 },
  { id: 'local_map_aptg', file: 'local_map_aptg.json', maxDays: 30 },
  { id: 'cgd_stations', file: 'cgd_stations.json', maxDays: 30 },
  { id: 'land_values', file: 'land_values.json', maxDays: 90, optional: true },
];

function readSnap(file) {
  const p = path.join(SNAP, file);
  if (!fs.existsSync(p)) return { present: false, ageDays: null, asOf: null, path: file };
  try {
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    const asOf = j.asOf || j.fetchedAt || j.checked_at || j.date || null;
    const t = Date.parse(asOf || '');
    const ageDays = Number.isFinite(t) ? (Date.now() - t) / 864e5 : null;
    return { present: true, ageDays, asOf, path: file, records: Array.isArray(j.records) ? j.records.length : (j.features?.length ?? j.count ?? null) };
  } catch (e) {
    return { present: true, ageDays: null, asOf: null, path: file, error: e.message };
  }
}

function sourceHealth(row) {
  const snap = readSnap(row.file);
  if (!snap.present) {
    return {
      id: row.id, step: row.optional ? 'estimate' : 'missing',
      ok: !!row.optional, ageDays: null, message: row.optional
        ? 'No snapshot — use regional estimate until Mac fetcher commits one'
        : `Missing snapshot ${row.file}`,
      snapshot: snap,
    };
  }
  const stale = snap.ageDays != null && snap.ageDays > (row.maxDays ?? 30);
  const warn = snap.ageDays != null && snap.ageDays > 7;
  return {
    id: row.id,
    step: stale ? 'estimate' : (warn ? 'snapshot' : 'snapshot'),
    ok: !stale || !!row.optional,
    ageDays: snap.ageDays,
    message: stale
      ? `Snapshot older than ${row.maxDays}d (${snap.ageDays?.toFixed(1)}d) — fall back to estimate`
      : (warn ? `Snapshot ${snap.ageDays?.toFixed(1)}d old (cache window)` : `Snapshot ready (${snap.asOf || 'dated'})`),
    snapshot: snap,
  };
}

/** Pure health report (also used by unit tests and the GH Action). */
export function healthReport({ now = Date.now(), live = false } = {}) {
  const sources = CRITICAL.map(sourceHealth);
  const pins = Object.values(REF_PINS).map(p => ({
    ...p,
    parameters: {
      injection: { step: 'snapshot', note: 'GOBARdhan / network snapshot' },
      groundwater: { step: live ? 'live' : 'cache', note: live ? 'live probe requested' : 'use /api/groundwater at pin' },
      landcover: { step: live ? 'live' : 'cache', note: live ? 'live probe requested' : 'use /api/landcover at pin' },
      power: { step: 'snapshot', note: 'APIIC snapshot + OSM cross-check' },
      roads: { step: live ? 'live' : 'estimate', note: 'OSM roads part' },
    },
  }));
  const failing = sources.filter(s => !s.ok);
  const warn = sources.filter(s => s.ok && s.ageDays != null && s.ageDays > 7);
  return {
    ok: failing.length === 0,
    model: '8.5',
    checkedAt: new Date(now).toISOString(),
    pins,
    sources,
    failing: failing.map(s => s.id),
    warn: warn.map(s => s.id),
    rule: 'live → cache ≤30d → dated snapshot → regional estimate; daily Action fails if any critical source below cache >7d without a usable snapshot',
  };
}

export default async function handler(req) {
  const url = new URL(req.url, 'http://localhost');
  const live = url.searchParams.get('live') === '1';
  const report = healthReport({ live });
  return json(report, { status: report.ok ? 200 : 503, cache: 300 });
}
