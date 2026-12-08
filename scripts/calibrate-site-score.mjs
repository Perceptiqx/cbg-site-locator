#!/usr/bin/env node
/**
 * Model 8.5 calibration — ~40 pins across NTR / Krishna / Khammam @ 15 TPD.
 * Computes Location-cost ₹/kg distributions and writes p10/p90 into
 * feedstock_library.json site_score_scales (or --dry-run).
 *
 *   node scripts/calibrate-site-score.mjs
 *   node scripts/calibrate-site-score.mjs --dry-run
 *   node scripts/calibrate-site-score.mjs --write
 *   node scripts/calibrate-site-score.mjs --fixture
 *
 * Default mode calls CALIBRATE_BASE_URL (or http://localhost:5173) and rejects
 * a calibration where more than 20% of source results are estimates/errors.
 * --fixture is the explicit offline/test-only path.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { calibrationPins, fixtureLive, fixtureAnalysis } from './calibrate-site-score.fixture.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WEBAPP = path.join(ROOT, 'webapp');
const LIB = path.join(WEBAPP, 'public/data/feedstock_library.json');

const write = process.argv.includes('--write');
const dry = process.argv.includes('--dry-run') || !write;
const fixture = process.argv.includes('--fixture');
const baseUrl = (process.env.CALIBRATE_BASE_URL || 'http://localhost:5173').replace(/\/$/, '');

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i), hi = Math.ceil(i);
  if (lo === hi) return sorted[lo];
  return sorted[lo] * (hi - i) + sorted[hi] * (i - lo);
}

const readJson = name => JSON.parse(fs.readFileSync(path.join(WEBAPP, 'public/data', name), 'utf8'));
const network = {
  ipsv: readJson('ipsv.geojson').features,
  cgs: readJson('cgs.geojson').features,
  cng: readJson('cng.geojson').features,
  mother: readJson('mother.geojson').features,
  ga: readJson('ga.json'),
};
const km = (a, b) => {
  const rad = n => n * Math.PI / 180, dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(x));
};
const nearest = (features, pt, filter = () => true) => features.filter(filter)
  .map(f => ({ f, d: km(pt, f.geometry.coordinates) })).sort((a, b) => a.d - b.d)[0] || null;
function snapshotAnalysis(pin) {
  const pt = [pin.lon, pin.lat], tapoff = nearest(network.ipsv, pt, f => f.properties?.tapoff === true);
  const cgs = nearest(network.cgs, pt), cng = nearest(network.cng, pt, f => /operational/i.test(f.properties?.status || ''));
  const mother = nearest(network.mother, pt, f => /operational/i.test(f.properties?.status || ''));
  const outlets = network.cng.filter(f => /operational/i.test(f.properties?.status || '')).map(f => ({
    f, d: km(pt, f.geometry.coordinates), type: 'cng', name: f.properties?.name,
  })).filter(row => row.d <= 120).sort((a, b) => a.d - b.d).slice(0, 80);
  const gaCode = pin.district === 'Khammam' ? '9.68' : '5.06', ga = network.ga[gaCode];
  return {
    pt, tapoff, cgs, cng, mother, cng50: outlets.filter(row => row.d <= 50).length,
    ga: { code: gaCode, ...ga },
    tapCluster: { plants: tapoff?.f?.properties?.plants_75km || 0, tpd: tapoff?.f?.properties?.tpd_75km || 0, radiusKm: 75 },
    cascadeOutlets: outlets,
  };
}

async function api(pathname, options = {}) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 90000);
  try {
    const response = await fetch(baseUrl + pathname, { ...options, signal: ctl.signal, headers: { 'content-type': 'application/json', ...(options.headers || {}) } });
    const body = await response.json().catch(() => ({ error: 'Non-JSON response' }));
    if (!response.ok || body.error) throw new Error(`${pathname}: HTTP ${response.status} ${body.error || ''}`.trim());
    return body;
  } finally { clearTimeout(timer); }
}
async function liveFor(pin, analysis) {
  const q = `lat=${pin.lat}&lon=${pin.lon}`;
  const specs = {
    place: () => api(`/api/place?${q}`),
    landcover: () => api(`/api/landcover?${q}`),
    groundwater: () => api(`/api/groundwater?${q}&r=50`),
    osm: () => api(`/api/osm?${q}&parts=power,places,roads,water`),
    soil: () => api(`/api/soil?${q}`),
    flood: () => api(`/api/landcover?kind=flood&${q}`),
    apiic: () => api(`/api/industries?kind=utilities&${q}&r=25`),
    routes: () => api('/api/routes', {
      method: 'POST',
      body: JSON.stringify({ origin: [pin.lon, pin.lat], destinations: analysis.cascadeOutlets.slice(0, 12).map((row, i) => ({ id: `cng-${i}`, at: row.f.geometry.coordinates })) }),
    }),
  };
  const jobs = Object.entries(specs), entries = new Array(jobs.length);
  const stepFor = (id, value) => {
    if (id === 'place') return value?.district ? 'live' : 'estimate';
    if (id === 'landcover') return Object.keys(value?.byRadius || {}).length && !value?.stale ? 'live' : 'estimate';
    if (id === 'groundwater') return (value?.stationCount || value?.stations?.length) ? 'live' : 'estimate';
    if (id === 'osm') return Object.values(value?.parts || {}).some(part => part.ok) ? 'live' : 'estimate';
    if (id === 'soil') return Number.isFinite(value?.phh2o) && !value?.stale ? 'live' : 'estimate';
    if (id === 'flood') return value?.ok && !value?.stale ? 'live' : 'estimate';
    if (id === 'apiic') return (value?.sources || []).some(source => ['updated', 'cached', 'limited'].includes(source.status)) ? 'live' : 'estimate';
    if (id === 'routes') return (value?.routes || []).some(route => Number.isFinite(route.roadKm)) ? 'live' : 'estimate';
    return 'estimate';
  };
  let cursor = 0;
  await Promise.all([0, 1].map(async () => {
    while (cursor < jobs.length) {
      const i = cursor++, [id, run] = jobs[i];
      try {
        const value = await run();
        entries[i] = [id, { step: stepFor(id, value), value }];
      }
      catch (error) { entries[i] = [id, { step: 'error', error: error.message }]; }
    }
  }));
  const sources = Object.fromEntries(entries);
  const live = {
    place: sources.place.value || null,
    land: sources.landcover.value || null,
    gw: sources.groundwater.value || null,
    osm: sources.osm.value || null,
    soil: sources.soil.value || null,
    flood: sources.flood.value || null,
    utilities: sources.apiic.value || null,
    routes: sources.routes.value || null,
  };
  return { live, sources };
}

const { evaluateSite } = await import(pathToFileURL(path.join(WEBAPP, 'src/assessment.js')).href);
const pins = calibrationPins();
const rows = [], evaluations = [];

for (const pin of pins) {
  const analysis = fixture ? fixtureAnalysis(pin) : snapshotAnalysis(pin);
  const sourceResult = fixture
    ? { live: fixtureLive(pin), sources: Object.fromEntries(['place', 'landcover', 'groundwater', 'osm', 'soil', 'flood', 'apiic', 'routes'].map(id => [id, { step: 'fixture' }])) }
    : await liveFor(pin, analysis);
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, sourceResult.live, analysis, null, {});
  evaluations.push(A);
  const r = A.score.strategy?.routes?.find(x => x.mode === A.basisRoute) || A.score.strategy?.routes?.[0];
  const factors = A.score.parts.economics?.factors || [];
  const byLabel = Object.fromEntries(factors.map(f => [f.label, f]));
  const works = factors.find(f => /Site works/i.test(f.label));
  rows.push({
    id: pin.id, district: pin.district, lat: pin.lat, lon: pin.lon,
    score: A.score.score,
    feedstock: r?.feedKg ?? null,
    deliveryGross: r?.deliveryGrossKg ?? null,
    power: r?.powerKg ?? null,
    siteWorks: works && Number.isFinite(A.scoreInputs?.economics?.costs?.capital) ? (A.autoFloodPlatform?.floodMitigationCapexCr || 0) : null,
    // Prefer actual ₹/kg from factor basis parse is hard — recompute from route + economics:
    feedKg: r?.feedKg, deliveryGrossKg: r?.deliveryGrossKg, powerKg: r?.powerKg,
    fomKg: A.basisEconomics?.digestate?.fomNetAnnual && A.basisEconomics?.annualKg
      ? A.basisEconomics.digestate.fomNetAnnual / A.basisEconomics.annualKg : null,
    siteWorksKg: (() => {
      const f = factors.find(x => /Site works/i.test(x.label));
      // Extract from known evaluation via location-cost when available
      return f && f.known !== false ? null : null;
    })(),
    verdict: A.decision?.feasibility?.outcome,
    sourceSteps: Object.fromEntries(Object.entries(sourceResult.sources).map(([id, value]) => [id, value.step])),
  });
}

// Recompute siteWorksKg properly via location-cost module
const { siteWorksInrPerKg, fomCreditInrPerKg } = await import(pathToFileURL(path.join(WEBAPP, 'src/location-cost.js')).href);
for (let i = 0; i < rows.length; i++) {
  const A = evaluations[i];
  const works = siteWorksInrPerKg(A.scoreInputs, { roadAccessKm: A.roadAccessKm, floodReview: A.score.gates.some(g => g.kind === 'flood' && g.status === 'review') });
  rows[i].siteWorksKg = works.inrPerKg;
  rows[i].fomKg = fomCreditInrPerKg(A.scoreInputs);
  rows[i].score = A.score.score;
}

const sourceRows = rows.flatMap(row => Object.values(row.sourceSteps || {}));
const estimateShare = fixture ? 0 : sourceRows.filter(step => step !== 'live').length / Math.max(1, sourceRows.length);
if (!fixture && estimateShare > 0.2) {
  throw new Error(`Live calibration rejected: ${(estimateShare * 100).toFixed(1)}% of source results are estimates/errors (>20%). Start the app at ${baseUrl}, fix upstream access, or use --fixture explicitly for offline test data.`);
}

const series = {
  feedstockInrPerKg: rows.map(r => r.feedKg).filter(Number.isFinite).sort((a, b) => a - b),
  deliveryGrossInrPerKg: rows.map(r => r.deliveryGrossKg).filter(Number.isFinite).sort((a, b) => a - b),
  powerInrPerKg: rows.map(r => r.powerKg).filter(Number.isFinite).sort((a, b) => a - b),
  siteWorksInrPerKg: rows.map(r => r.siteWorksKg).filter(Number.isFinite).sort((a, b) => a - b),
  fomCreditInrPerKg: rows.map(r => r.fomKg).filter(Number.isFinite).sort((a, b) => a - b),
};

const scales = {};
for (const [k, arr] of Object.entries(series)) {
  scales[k] = { p10: +quantile(arr, 0.1).toFixed(3), p90: +quantile(arr, 0.9).toFixed(3), n: arr.length };
}
// FOM: higher better → keep p10 high, p90 low if distribution supports it
if (scales.fomCreditInrPerKg.p10 < scales.fomCreditInrPerKg.p90) {
  const a = scales.fomCreditInrPerKg.p10, b = scales.fomCreditInrPerKg.p90;
  scales.fomCreditInrPerKg = { p10: b, p90: a, n: scales.fomCreditInrPerKg.n };
}

const scores = rows.map(r => r.score).filter(Number.isFinite).sort((a, b) => a - b);
const pinA = rows.find(r => r.id === 'A');
const aRank = pinA ? scores.filter(s => s <= pinA.score).length / scores.length : null;

const report = {
  asOf: new Date().toISOString(),
  mode: fixture ? 'fixture' : 'live-api',
  baseUrl: fixture ? null : baseUrl,
  tpd: 15,
  pins: rows.length,
  districts: ['NTR', 'Krishna', 'Khammam'],
  estimateShare,
  sourceStepCounts: Object.fromEntries([...new Set(sourceRows)].map(step => [step, sourceRows.filter(value => value === step).length])),
  pinSources: rows.map(row => ({ id: row.id, district: row.district, steps: row.sourceSteps })),
  scales,
  scoreP10: quantile(scores, 0.1),
  scoreP90: quantile(scores, 0.9),
  pinA: pinA ? { score: pinA.score, percentile: aRank, topDecile: aRank >= 0.9 } : null,
  sample: rows.slice(0, 5),
};

console.log(JSON.stringify(report, null, 2));

if (!dry) {
  const lib = JSON.parse(fs.readFileSync(LIB, 'utf8'));
  const cur = lib.globals.site_score_scales.value;
  for (const [k, v] of Object.entries(scales)) {
    if (cur[k]) { cur[k].p10 = v.p10; cur[k].p90 = v.p90; }
  }
  cur.calibration = {
    pins: rows.length,
    districts: ['NTR', 'Krishna', 'Khammam'],
    tpd: 15,
    asOf: report.asOf.slice(0, 10),
    note: 'Updated by scripts/calibrate-site-score.mjs',
  };
  lib.globals.site_score_scales.asOf = report.asOf.slice(0, 10);
  lib.globals.site_score_scales.source = `Model 8.5 calibration ${rows.length} pins @ 15 TPD, ${report.mode} (${report.asOf.slice(0, 10)})`;
  fs.writeFileSync(LIB, JSON.stringify(lib, null, 2) + '\n');
  console.error(`Wrote p10/p90 into ${LIB}`);
} else {
  console.error('Dry-run only. Pass --write to update feedstock_library.json.');
}
