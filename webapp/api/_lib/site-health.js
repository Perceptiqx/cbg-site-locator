/**
 * Model 8.5.2 / 8.6 source health for three reference pins.
 * Served by GET /api/config?health=1 (and &live=1) — Hobby plan caps at 12 serverless functions.
 * Live probe handlers live in site-health-probes.js so the config function does not
 * bundle osm/landcover/groundwater tiles on every /api/config request.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { json } from './util.js';
import { PROBE_TIMEOUT_MS, PROBE_BATCH_SIZE, LIVE_BUDGET_MS } from './site-health-constants.js';

export { PROBE_TIMEOUT_MS, PROBE_BATCH_SIZE, LIVE_BUDGET_MS };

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
  { id: 'osm_tiles', file: 'tiles/index.json', maxDays: 14 },
  { id: 'cgd_stations', file: 'cgd_stations.json', maxDays: 30 },
  { id: 'land_values', file: 'land_values.json', maxDays: 90, optional: true },
];

function readSnap(file, now = Date.now()) {
  const p = path.join(SNAP, file);
  if (!fs.existsSync(p)) return { present: false, ageDays: null, asOf: null, path: file };
  try {
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    const asOf = j.asOf || j.fetchedAt || j.checked_at || j.date || null;
    const t = Date.parse(asOf || '');
    const ageDays = Number.isFinite(t) ? (now - t) / 864e5 : null;
    const records = Array.isArray(j.records) ? j.records.length
      : Array.isArray(j.features) ? j.features.length
        : (j.count ?? null);
    return { present: true, ageDays, asOf, path: file, records };
  } catch (e) {
    return { present: true, ageDays: null, asOf: null, path: file, error: e.message };
  }
}

function sourceHealth(row, now) {
  const snap = readSnap(row.file, now);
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

const probeSpecs = pin => [
  { id: 'groundwater', method: 'GET', path: `/api/groundwater?lat=${pin.lat}&lon=${pin.lon}&r=20` },
  { id: 'landcover', method: 'GET', path: `/api/landcover?lat=${pin.lat}&lon=${pin.lon}` },
  { id: 'roads', method: 'GET', path: `/api/osm?lat=${pin.lat}&lon=${pin.lon}&parts=roads` },
  {
    id: 'routes', method: 'POST', path: '/api/routes',
    body: { origin: [pin.lon, pin.lat], destinations: [{ id: 'health-road', at: [pin.lon + 0.01, pin.lat + 0.01] }] },
  },
  { id: 'soil', method: 'GET', path: `/api/soil?lat=${pin.lat}&lon=${pin.lon}` },
  { id: 'flood', method: 'GET', path: `/api/landcover?kind=flood&lat=${pin.lat}&lon=${pin.lon}` },
  { id: 'apiic', method: 'GET', path: `/api/industries?kind=utilities&lat=${pin.lat}&lon=${pin.lon}&r=15` },
];

function markTimedOut(results, jobs, started) {
  for (const job of jobs) {
    const key = `${job.pin.id}:${job.spec.id}`;
    if (!results.has(key)) {
      results.set(key, {
        httpStatus: 200, latencyMs: Date.now() - started, value: null, step: 'timed out',
        error: 'timed out',
      });
    }
  }
}

async function liveProbes(pins, probe) {
  const jobs = pins.flatMap(pin => probeSpecs(pin).map(spec => ({ pin, spec })));
  const results = new Map();
  const started = Date.now();
  let timedOut = false;
  const budgetDeadline = () => new Promise(resolve => {
    const left = LIVE_BUDGET_MS - (Date.now() - started);
    if (left <= 0) return resolve('budget');
    setTimeout(() => resolve('budget'), left);
  });

  for (let i = 0; i < jobs.length; i += PROBE_BATCH_SIZE) {
    if (Date.now() - started >= LIVE_BUDGET_MS) {
      timedOut = true;
      markTimedOut(results, jobs.slice(i), started);
      break;
    }
    const remaining = LIVE_BUDGET_MS - (Date.now() - started);
    const batch = jobs.slice(i, i + PROBE_BATCH_SIZE);
    const batchWork = Promise.all(batch.map(async job => {
      let result;
      try {
        result = await probe(job.spec, {
          pin: job.pin,
          timeoutMs: Math.min(PROBE_TIMEOUT_MS, Math.max(250, remaining)),
        });
      } catch (error) {
        const isTimeout = error.name === 'AbortError' || /timed out/i.test(error.message);
        result = {
          httpStatus: 200,
          latencyMs: Date.now() - started,
          value: null,
          step: isTimeout ? 'timed out' : 'error',
          error: isTimeout ? 'timed out' : error.message,
        };
      }
      if (result?.step === 'error' && /timed out/i.test(result.error || '')) {
        result = { ...result, httpStatus: 200, step: 'timed out', error: 'timed out' };
      }
      results.set(`${job.pin.id}:${job.spec.id}`, result);
    }));

    const winner = await Promise.race([batchWork.then(() => 'done'), budgetDeadline()]);
    if (winner === 'budget') {
      timedOut = true;
      markTimedOut(results, jobs.slice(i), started);
      break;
    }
  }
  return { results, timedOut, elapsedMs: Date.now() - started };
}

/** Preview HTTP probe helper — uses VERCEL_AUTOMATION_BYPASS_SECRET when set. */
export function previewHeaders(extra = {}) {
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || '';
  return {
    ...extra,
    ...(bypass ? { 'x-vercel-protection-bypass': bypass } : {}),
  };
}

export async function previewFetch(url, init = {}) {
  const headers = previewHeaders(init.headers || {});
  const u = new URL(url);
  u.searchParams.set('_cb', String(Date.now()));
  return fetch(u, { ...init, headers });
}

function baseHealthReport({ now = Date.now() } = {}) {
  const sources = CRITICAL.map(row => sourceHealth(row, now));
  const pins = Object.values(REF_PINS).map(p => ({
    ...p,
    parameters: {
      injection: { step: 'snapshot', note: 'GOBARdhan / network snapshot' },
      groundwater: { step: 'cache', note: 'use /api/groundwater at pin' },
      landcover: { step: 'cache', note: 'use /api/landcover at pin' },
      power: { step: 'snapshot', note: 'APIIC snapshot + OSM cross-check' },
      roads: { step: 'estimate', note: 'OSM roads part' },
      routes: { step: 'estimate', note: 'OSRM road route' },
      soil: { step: 'cache', note: 'SoilGrids pH' },
      flood: { step: 'cache', note: 'JRC occurrence + Copernicus DEM' },
      apiic: { step: 'snapshot', note: 'APIIC utilities' },
    },
  }));
  const failing = sources.filter(s => !s.ok);
  const warn = sources.filter(s => s.ok && s.ageDays != null && s.ageDays > 7);
  return {
    ok: failing.length === 0,
    model: '8.8.1',
    checkedAt: new Date(now).toISOString(),
    pins,
    sources,
    failing: failing.map(s => s.id),
    warn: warn.map(s => s.id),
    rule: 'live → cache ≤30d → dated snapshot → regional estimate; daily Action fails if any critical source below cache >7d without a usable snapshot',
  };
}

/**
 * Non-live calls remain synchronous. A live call returns a Promise and performs
 * bounded handler probes in batches of 4 (8 s each, hard-stop 40 s).
 * Live responses always HTTP 200 with completed probes + "timed out" for the rest.
 */
export function healthReport({ now = Date.now(), live = false, probe } = {}) {
  const report = baseHealthReport({ now });
  if (!live) return report;
  const t0 = Date.now();
  const resolveProbe = probe
    ? Promise.resolve(probe)
    : import('./site-health-probes.js').then(m => m.localProbe);
  return resolveProbe.then(localProbe => liveProbes(report.pins, localProbe).then(({ results, timedOut, elapsedMs: probedMs }) => {
    for (const pin of report.pins) {
      for (const id of ['groundwater', 'landcover', 'roads', 'routes', 'soil', 'flood', 'apiic']) {
        pin.parameters[id] = results.get(`${pin.id}:${id}`) || {
          httpStatus: 200, latencyMs: probedMs, value: null, step: 'timed out', error: 'timed out',
        };
      }
      pin.parameters.power = pin.parameters.apiic;
    }
    const rows = report.pins.flatMap(pin => Object.entries(pin.parameters)
      .filter(([id]) => !['injection', 'power'].includes(id))
      .map(([source, result]) => ({ pin: pin.id, source, ...result })));
    const elapsedMs = Math.min(Date.now() - t0, LIVE_BUDGET_MS + 250);
    report.live = {
      requested: true,
      timeoutMs: PROBE_TIMEOUT_MS,
      batchSize: PROBE_BATCH_SIZE,
      budgetMs: LIVE_BUDGET_MS,
      hardStopMs: LIVE_BUDGET_MS,
      elapsedMs,
      timedOut: !!timedOut || rows.some(r => r.step === 'timed out'),
      concurrency: `batches-of-${PROBE_BATCH_SIZE}`,
      ok: true,
      counts: Object.fromEntries(
        ['live', 'estimate', 'error', 'snapshot', 'timed out'].map(step => [step, rows.filter(row => row.step === step).length]),
      ),
    };
    report.ok = true;
    return report;
  }));
}

/** Direct lib import for tests / Action; production serves via api/config.js ?health=1. */
export default async function handler(req) {
  const url = new URL(req.url, 'http://localhost');
  const live = url.searchParams.get('live') === '1';
  const report = await healthReport({ live });
  return json(report, { status: live || report.ok ? 200 : 503, cache: live ? 60 : 300 });
}
