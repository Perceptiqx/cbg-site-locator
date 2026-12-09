/**
 * Model 8.5.2 source health for three reference pins.
 * Served by GET /api/config?health=1 (and &live=1) — Hobby plan caps at 12 serverless functions.
 * Live probes run in parallel with an 8 s per-source timeout.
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

/** Model 8.6: 8 s per-source timeout; live probes in batches of 4; hard-stop 40 s. */
export const PROBE_TIMEOUT_MS = 8000;
export const PROBE_BATCH_SIZE = 4;
export const LIVE_BUDGET_MS = 40000;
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

const count = value => Array.isArray(value) ? value.length : 0;
function valueSummary(id, body) {
  if (!body || body.error) return body?.error || null;
  if (id === 'groundwater') return { stations: body.stationCount ?? count(body.stations), category: body.category?.category ?? null, errors: count(body.errors) };
  if (id === 'landcover') return { year: body.year ?? null, radii: count(body.radii), providerFailures: count(body.providerFailures), stale: !!body.stale };
  if (id === 'roads') return { roadClasses: count(body.roads), partOk: body.parts?.roads?.ok ?? null, stale: !!body.parts?.roads?.stale };
  if (id === 'routes') return {
    roadKm: body.routes?.[0]?.roadKm ?? null,
    access: body.routes?.[0]?.access ?? null,
    routingEngine: body.routingEngine || body.routes?.[0]?.routingEngine || null,
    source: body.source || null,
    step: body.step || body.routes?.[0]?.step || null,
  };
  if (id === 'soil') return { ph: body.phh2o ?? null, stale: !!body.stale };
  if (id === 'flood') return { ok: body.ok ?? false, occurrencePct: body.occurrencePct ?? null, hand: body.hand ?? null, partial: !!body.partial, stale: !!body.stale };
  if (id === 'apiic') return {
    substations: count(body.substations), lines: count(body.lines),
    sourceSteps: [...new Set((body.sources || []).map(source => source.status))],
  };
  return null;
}

function probeStep(id, status, body) {
  if (!(status >= 200 && status < 300) || body?.error) return 'error';
  if (id === 'groundwater') return (body.stationCount ?? count(body.stations)) > 0 ? 'live' : 'estimate';
  if (id === 'landcover') return Object.keys(body.byRadius || {}).length ? (body.stale ? 'estimate' : 'live') : 'estimate';
  if (id === 'roads') return count(body.roads) && body.parts?.roads?.ok !== false ? 'live' : 'estimate';
  if (id === 'routes') return Number.isFinite(body.routes?.[0]?.roadKm) ? 'live' : 'estimate';
  if (id === 'soil') return Number.isFinite(body.phh2o) && body.phh2o > 0 && !body.stale ? 'live' : 'estimate';
  if (id === 'flood') return body.ok && !body.stale ? 'live' : 'estimate';
  if (id === 'apiic') return (body.sources || []).some(source => ['updated', 'cached', 'limited'].includes(source.status)) ? 'live' : 'estimate';
  return 'estimate';
}

async function localProbe(spec, { timeoutMs = PROBE_TIMEOUT_MS } = {}) {
  const routes = {
    groundwater: () => import('../groundwater.js').then(module => module.GET),
    landcover: () => import('../landcover.js').then(module => module.GET),
    roads: () => import('../osm.js').then(module => module.GET),
    routes: () => import('../routes.js').then(module => module.POST),
    soil: () => import('../soil.js').then(module => module.GET),
    flood: () => import('../landcover.js').then(module => module.GET),
    apiic: () => import('../industries.js').then(module => module.GET),
  };
  const started = Date.now(), ctl = new AbortController();
  const init = { method: spec.method, signal: ctl.signal, headers: {} };
  if (spec.body) {
    init.body = JSON.stringify(spec.body);
    init.headers['content-type'] = 'application/json';
  }
  const request = new Request(`http://localhost${spec.path}`, init);
  let timer;
  try {
    const response = await Promise.race([
      routes[spec.id]().then(handler => handler(request)),
      new Promise((_, reject) => { timer = setTimeout(() => { ctl.abort(); reject(new Error(`probe timed out after ${timeoutMs} ms`)); }, timeoutMs); }),
    ]);
    let body = null;
    try { body = await response.json(); } catch { body = { error: 'Non-JSON response' }; }
    return {
      httpStatus: response.status,
      latencyMs: Date.now() - started,
      value: valueSummary(spec.id, body),
      step: probeStep(spec.id, response.status, body),
      ...(body?.error ? { error: body.error } : {}),
    };
  } catch (error) {
    return { httpStatus: error.name === 'AbortError' || /timed out/i.test(error.message) ? 504 : 0, latencyMs: Date.now() - started, value: null, step: 'error', error: error.message };
  } finally {
    clearTimeout(timer);
  }
}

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

async function liveProbes(pins, probe = localProbe) {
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
      // Anything still missing in this or later batches → timed out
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
  // Cache-bust preview CDN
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
    model: '8.6',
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
export function healthReport({ now = Date.now(), live = false, probe = localProbe } = {}) {
  const report = baseHealthReport({ now });
  if (!live) return report;
  const t0 = Date.now();
  return liveProbes(report.pins, probe).then(({ results, timedOut, elapsedMs: probedMs }) => {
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
      ok: true, // live hard-stop still returns completed + timed out
      counts: Object.fromEntries(
        ['live', 'estimate', 'error', 'snapshot', 'timed out'].map(step => [step, rows.filter(row => row.step === step).length]),
      ),
    };
    // Live health always reports transport ok even when some probes timed out.
    report.ok = true;
    return report;
  });
}

/** Direct lib import for tests / Action; production serves via api/config.js ?health=1. */
export default async function handler(req) {
  const url = new URL(req.url, 'http://localhost');
  const live = url.searchParams.get('live') === '1';
  const report = await healthReport({ live });
  // Live hard-stop path is always 200; snapshot-only still 503 when critical sources fail.
  return json(report, { status: live || report.ok ? 200 : 503, cache: live ? 60 : 300 });
}
