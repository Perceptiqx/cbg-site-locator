/**
 * Cascade Workings snapshot for Pin A, Tiruvuru, Anantapur (PR Part 3).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateSite } from '../src/assessment.js';
import { setSubstationsCatalog } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { setGwCategoryData, gwCategoryAt } from '../src/gw-category.js';
import { nearest33kvSubstation } from '../src/power-substations.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const outPath = process.argv[2] || path.join(HERE, '../test/golden/cascade-workings.json');

const SS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8'));
const GW = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8'));
const MANDALS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8'));
setSubstationsCatalog(SS); setSS(SS); setGwCategoryData(GW, MANDALS);

const PINS = [
  { id: 'A', lat: 16.883371, lon: 80.249547, label: 'Pin A / MLV-7' },
  { id: 'Tiruvuru', lat: 17.05, lon: 80.55, label: 'Tiruvuru' },
  { id: 'Anantapur', lat: 14.6819, lon: 77.6006, label: 'Anantapur' },
];

function liveFor(p) {
  const cat = gwCategoryAt(p.lon, p.lat);
  const lead = nearest33kvSubstation([p.lon, p.lat], { maxKm: 15 });
  return {
    place: { state: p.id === 'A' || p.id === 'Tiruvuru' ? 'Andhra Pradesh' : 'Andhra Pradesh', district: p.id },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.45 }])) },
    gw: {
      stations: Array.from({ length: 6 }, (_, i) => ({
        name: `W${i}`, d: 1 + i, lat: p.lat, lon: p.lon,
        latest: { depth: 9, t: '2026-05-15' }, deepest: { depth: 40 }, dry_est: 12, age_days: 30,
        raw: [2016, 2017, 2018, 2019, 2020, 2021].map(y => ({ t: `${y}-05-15`, depth: 9 + (y - 2016) * 0.2 })),
      })),
      category: cat || { category: 'safe' },
    },
    flood: { occurrencePct: 0, hand: 9, drainDistanceKm: 3 },
    osm: {
      roads: [{ d: 0.5, class: 'primary', highway: 'primary' }],
      water: [{ d: 1.5, kind: 'canal', name: 'canal' }],
      villages: [{ d: 1.8, name: 'village', kind: 'village' }],
      substations: lead ? [{ name: lead.name, d: lead.roadKm / 1.35, voltages_kv: [lead.voltageKv], voltage_kv: lead.voltageKv, kind: 'substation' }] : [],
      lines: [], parts: { roads: { ok: true }, places: { ok: true }, power: { ok: true } },
    },
    landcoverAtPin: { class: 40, label: 'cropland' },
  };
}

function analysisFor(p) {
  return {
    pt: [p.lon, p.lat],
    tapoff: { d: p.id === 'A' ? 0.8 : 40, f: { properties: { status: 'planned', name: 'IP' } } },
    cgs: { d: 30 }, cng: { d: 12 }, cng50: 4, mother: { d: 18 },
    ga: { code: '5.06', residual_tpd: 18, name: 'GA' },
    cascadeOutlets: Array.from({ length: 4 }, (_, i) => ({
      d: 10 + i * 10, type: 'cng', name: `Outlet ${i + 1}`, absorptionKgDay: 900 + i * 50,
    })),
  };
}

const rows = [];
for (const p of PINS) {
  // Force cascade preference for Workings dump by selecting cascade delivery.
  const A = evaluateSite(
    { tpd: 15, scoringModel: '9.0', pinLandClass: 40, deliveryMode: 'cascade' },
    liveFor(p), analysisFor(p), null, {},
  );
  const C = A.basisEconomics || A.economics || {};
  const route = A.routePlan || A.score?.strategy || {};
  const cascade = (A.routes || []).find?.(r => r.mode === 'cascade')
    || route?.routes?.find?.(r => r.mode === 'cascade')
    || null;
  const MB = A.estimate?.digestate || A.inputs?.digestateMassBalance || null;
  const row = {
    id: p.id, label: p.label, lat: p.lat, lon: p.lon,
    score: A.score?.score ?? null,
    verdict: A.decision?.feasibility?.outcome || null,
    basisRoute: A.basisRoute,
    marginKg: C.marginKg ?? null,
    deliveryGrossKg: cascade?.deliveryGrossKg ?? C.deliveryGrossKg ?? null,
    deliveryCreditKg: cascade?.creditKg ?? C.deliveryCreditKg ?? null,
    deliveryNetKg: cascade?.deliveryNetKg ?? C.costs?.delivery ?? null,
    cascadeKm: cascade?.distanceKm ?? A.inputs?.roadKm ?? null,
    powerKg: C.costs?.power ?? null,
    feedstockKg: C.costs?.feedstock ?? null,
    capitalKg: C.capitalKg ?? null,
    digestate: MB ? {
      wetTDay: MB.wetTDay ?? MB.wetDigestateTDay,
      totalSolidsTDay: MB.totalSolidsTDay ?? MB.solidFomTDay,
      liquidM3Day: MB.liquidM3Day ?? MB.liquidTDay,
      recycledM3Day: MB.recycledM3Day ?? MB.recycledTDay,
    } : null,
    confirmInWriting: 'GAIL compression and transport payments — confirm in writing until signed offtake letter',
  };
  rows.push(row);
  console.log(JSON.stringify(row, null, 2));
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify({ asOf: new Date().toISOString(), rows }, null, 2));
console.error('wrote', outPath);
