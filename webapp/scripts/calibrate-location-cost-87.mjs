#!/usr/bin/env node
/**
 * Model 8.7 Location-cost calibration: 0.1° grid over AP+TG (≥200 land pins).
 * Writes webapp/public/data/calibration.json (fixture-based offline).
 *
 *   node webapp/scripts/calibrate-location-cost-87.mjs
 *   node webapp/scripts/calibrate-location-cost-87.mjs --write
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEBAPP = path.resolve(__dirname, '..');
const write = process.argv.includes('--write');

const { evaluateSite } = await import(pathToFileURL(path.join(WEBAPP, 'src/assessment.js')).href);
const { siteWorksInrPerKg, fomCreditInrPerKg } = await import(pathToFileURL(path.join(WEBAPP, 'src/location-cost.js')).href);

const BBOX = [76.5, 12.5, 85.0, 20.0]; // APTG
const STEP = 0.1;
const pins = [];
for (let lat = BBOX[1]; lat <= BBOX[3]; lat = +(lat + STEP).toFixed(4)) {
  for (let lon = BBOX[0]; lon <= BBOX[2]; lon = +(lon + STEP).toFixed(4)) {
    // Rough AP+TG land filter: skip ocean-ish corners.
    if (lat < 13.2 && lon > 80.5) continue;
    if (lat > 19.8 && lon < 77.5) continue;
    pins.push({ lat, lon });
  }
}
if (pins.length < 200) throw new Error(`Need ≥200 pins, got ${pins.length}`);

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i), hi = Math.ceil(i);
  if (lo === hi) return sorted[lo];
  return sorted[lo] * (hi - i) + sorted[hi] * (i - lo);
}

const feed = [], delivery = [], power = [], works = [], fom = [];
let used = 0;
for (const pin of pins) {
  const live = {
    place: { state: pin.lat >= 16.5 && pin.lon < 79.5 ? 'Telangana' : 'Andhra Pradesh', district: 'grid' },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.4 }])) },
    gw: { stations: [{ name: 'G', d: 2, latest: { depth: 10, t: '2026-11-01' }, deepest: { depth: 12 }, dry_est: 11, monthly: Array(8).fill({ depth: 10 }), age_days: 10 }], category: { category: 'safe' } },
    osm: {
      roads: [{ d: 1.0, class: 'primary', highway: 'primary' }],
      parts: { roads: { ok: true } },
      lines: [{ d: 5, voltage_kv: 33, name: 'SS', kind: 'line' }],
      substations: [{ d: 5, voltage_kv: 33, name: 'SS', kind: 'substation' }],
    },
    flood: { occurrencePct: 0, hand: 10, drainDistanceKm: 2 },
    landcoverAtPin: { class: 40, label: 'cropland' },
  };
  const analysis = {
    pt: [pin.lon, pin.lat],
    tapoff: { d: 8 + (pin.lat % 1) * 20, f: { properties: { status: 'operational', name: 'IP', tapoff: true } } },
    cgs: { d: 30 }, cng: { d: 15 }, mother: { d: 20 }, cng50: 3,
    ga: { code: '5.06', residual_tpd: 20 },
    tapCluster: { plants: 0, tpd: 0, radiusKm: 75 },
    cascadeOutlets: Array.from({ length: 5 }, (_, i) => ({ d: 15 + i * 8, type: 'cng', name: `O${i}`, absorptionKgDay: 900 })),
  };
  try {
    const A = evaluateSite({ tpd: 15, scoringModel: '8.7' }, live, analysis, null, {});
    const C = A.basisEconomics || A.economics;
    const r = (A.score?.strategy?.routes || A.scoreInputs?.routes || []).find(x => x.mode === (A.basisRoute || A.inputs?.deliveryMode))
      || (A.scoreInputs?.routes || [])[0];
    if (!C || C.marginKg == null) continue;
    const w = siteWorksInrPerKg(A.scoreInputs || A.inputs, { roadAccessKm: A.roadAccessKm });
    const f = fomCreditInrPerKg(A.scoreInputs || { economics: C, basisEconomics: C });
    if (Number.isFinite(C.costs?.feedstock)) feed.push(C.costs.feedstock);
    const gross = r?.deliveryGrossKg ?? (Number.isFinite(r?.deliveryKg) && Number.isFinite(r?.creditKg) ? r.deliveryKg + r.creditKg : C.costs?.delivery);
    if (Number.isFinite(gross)) delivery.push(gross);
    if (Number.isFinite(C.costs?.power)) power.push(C.costs.power);
    if (Number.isFinite(w.inrPerKg)) works.push(w.inrPerKg);
    if (Number.isFinite(f)) fom.push(f);
    used++;
  } catch {
    /* skip bad pin */
  }
}

const pack = (arr, invert = false) => {
  const s = [...arr].sort((a, b) => a - b);
  const p10 = +quantile(s, 0.1).toFixed(3);
  const p90 = +quantile(s, 0.9).toFixed(3);
  return invert ? { p10: p90, p90: p10 } : { p10, p90, n: s.length };
};

const out = {
  model: '8.7',
  asOf: '2026-12-10',
  grid: { bbox: BBOX, stepDeg: STEP, pinsAttempted: pins.length, pinsUsed: used },
  tpd: 15,
  locationCost: {
    feedstockInrPerKg: pack(feed),
    deliveryGrossInrPerKg: pack(delivery),
    powerInrPerKg: pack(power),
    siteWorksInrPerKg: pack(works),
    fomCreditInrPerKg: pack(fom, true),
  },
  note: 'Fixture-based 0.1° AP+TG grid calibration for Location-cost p10/p90. Re-run with --write after engine changes.',
};

const dest = path.join(WEBAPP, 'public/data/calibration.json');
console.log(JSON.stringify(out, null, 2));
if (used < 200) console.warn(`Warning: only ${used} pins produced costs (want ≥200)`);
if (write) {
  fs.writeFileSync(dest, JSON.stringify(out, null, 2) + '\n');
  console.log('Wrote', dest);
} else {
  console.log('Dry-run (pass --write to commit calibration.json)');
}
