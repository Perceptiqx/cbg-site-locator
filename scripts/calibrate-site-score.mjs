#!/usr/bin/env node
/**
 * Model 8.5 calibration — ~40 pins across NTR / Krishna / Khammam @ 15 TPD.
 * Computes Location-cost ₹/kg distributions and writes p10/p90 into
 * feedstock_library.json site_score_scales (or --dry-run).
 *
 *   node scripts/calibrate-site-score.mjs
 *   node scripts/calibrate-site-score.mjs --dry-run
 *   node scripts/calibrate-site-score.mjs --write
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WEBAPP = path.join(ROOT, 'webapp');
const LIB = path.join(WEBAPP, 'public/data/feedstock_library.json');

const write = process.argv.includes('--write');
const dry = process.argv.includes('--dry-run') || !write;

// Deterministic grid covering NTR / Krishna / Khammam corridors (~40 pins).
function buildPins() {
  const boxes = [
    { district: 'NTR', lat0: 16.70, lat1: 17.05, lon0: 80.35, lon1: 80.70 },
    { district: 'Krishna', lat0: 16.55, lat1: 16.95, lon0: 80.20, lon1: 80.55 },
    { district: 'Khammam', lat0: 16.95, lat1: 17.35, lon0: 79.95, lon1: 80.40 },
  ];
  const pins = [];
  for (const b of boxes) {
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const lat = b.lat0 + (b.lat1 - b.lat0) * (i + 0.5) / 4;
      const lon = b.lon0 + (b.lon1 - b.lon0) * (j + 0.5) / 4;
      pins.push({ id: `${b.district[0]}${i}${j}`, district: b.district, lat, lon });
    }
  }
  // Anchor pin A (MLV-7 corridor) — always included for DoD top-decile check.
  const anchor = { id: 'A', district: 'NTR', lat: 16.883371, lon: 80.249547 };
  return [anchor, ...pins].slice(0, 41);
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i), hi = Math.ceil(i);
  if (lo === hi) return sorted[lo];
  return sorted[lo] * (hi - i) + sorted[hi] * (i - lo);
}

function syntheticLive(pin) {
  const wells = Array.from({ length: 6 }, (_, i) => ({
    name: `W${i}`, d: 1 + i * 2, lat: pin.lat, lon: pin.lon,
    latest: { depth: 6 + (pin.district === 'Khammam' ? 8 : 2) + i, t: '2026-11-25' },
    deepest: { depth: 12 + i }, dry_est: 10 + i,
    monthly: Array.from({ length: 8 }, () => ({ depth: 8 + i })),
    last_year: { depth: 7 + i }, age_days: 5,
  }));
  const crop = pin.district === 'Khammam' ? 0.25 : 0.5;
  return {
    place: { state: pin.district === 'Khammam' ? 'Telangana' : 'Andhra Pradesh', district: pin.district },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * crop }])) },
    gw: { stations: wells, category: { category: pin.district === 'Khammam' ? 'semi-critical' : 'safe' } },
    osm: {
      roads: [{ d: 0.5 + (pin.id === 'A' ? 0 : 1.5), class: 'primary' }],
      lines: [{ d: 2 + (pin.district === 'Khammam' ? 5 : 0), voltage_kv: 33, name: 'SS' }],
      substations: [{ d: 3, voltage_kv: 33, name: 'SS', kind: 'substation' }],
    },
    flood: { occurrencePct: 0, hand: pin.district === 'Khammam' ? 9 : 4, drainDistanceKm: 2 },
  };
}

function analysisFor(pin) {
  const nearInj = pin.id === 'A' || (pin.district === 'NTR' && pin.lon < 80.4);
  const tap = nearInj ? 0.8 + Math.abs(pin.lat - 16.88) * 20 : 22 + Math.abs(pin.lat - 17) * 10;
  return {
    pt: [pin.lon, pin.lat],
    tapoff: { d: tap, f: { properties: { status: 'planned', name: nearInj ? 'MLV-7' : 'far', id: 'X' } } },
    cgs: { d: nearInj ? 35 : 55 },
    cng: { d: 8 }, mother: { d: 15 }, cng50: 4,
    ga: { code: pin.district === 'Khammam' ? '9.68' : '5.06', residual_tpd: pin.district === 'Khammam' ? 5.38 : 27.83 },
    tapCluster: { plants: nearInj ? 1 : 0, tpd: nearInj ? 12 : 0, radiusKm: 25 },
    cascadeOutlets: Array.from({ length: 6 }, (_, i) => ({ d: 10 + i * 8, type: 'cng', name: `O${i}`, absorptionKgDay: 800 })),
  };
}

const { evaluateSite } = await import(pathToFileURL(path.join(WEBAPP, 'src/assessment.js')).href);
const pins = buildPins();
const rows = [];

for (const pin of pins) {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, syntheticLive(pin), analysisFor(pin), null, {});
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
  });
}

// Recompute siteWorksKg properly via location-cost module
const { siteWorksInrPerKg, fomCreditInrPerKg } = await import(pathToFileURL(path.join(WEBAPP, 'src/location-cost.js')).href);
for (let i = 0; i < pins.length; i++) {
  const pin = pins[i];
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, syntheticLive(pin), analysisFor(pin), null, {});
  const works = siteWorksInrPerKg(A.scoreInputs, { roadAccessKm: A.roadAccessKm, floodReview: A.score.gates.some(g => g.kind === 'flood' && g.status === 'review') });
  rows[i].siteWorksKg = works.inrPerKg;
  rows[i].fomKg = fomCreditInrPerKg(A.scoreInputs);
  rows[i].score = A.score.score;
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
  tpd: 15,
  pins: rows.length,
  districts: ['NTR', 'Krishna', 'Khammam'],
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
  lib.globals.site_score_scales.source = `Model 8.5 calibration ${rows.length} synthetic pins @ 15 TPD (${report.asOf.slice(0, 10)})`;
  fs.writeFileSync(LIB, JSON.stringify(lib, null, 2) + '\n');
  console.error(`Wrote p10/p90 into ${LIB}`);
} else {
  console.error('Dry-run only. Pass --write to update feedstock_library.json.');
}
