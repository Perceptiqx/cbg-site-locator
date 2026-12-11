/**
 * Snapshot score / margin / verdict / route / power+water for the 15 audit pins.
 * Usage: node scripts/audit-golden-snapshot.mjs [out.json]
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
const outPath = process.argv[2] || path.join(HERE, '../test/golden/before-snapshot.json');

const SS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8'));
const GW = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8'));
const MANDALS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8'));
setSubstationsCatalog(SS); setSS(SS); setGwCategoryData(GW, MANDALS);

const PINS = [
  { id: 'A', lat: 16.883371, lon: 80.249547, label: 'MLV-7 / Pin A' },
  { id: 'Shaligouraram', lat: 17.2924, lon: 79.4022 },
  { id: 'Kadiri', lat: 14.1716, lon: 78.1722 },
  { id: 'Jagtial', lat: 18.79, lon: 78.91 },
  { id: 'Khammam', lat: 17.30, lon: 80.20 },
  { id: 'Tiruvuru', lat: 17.05, lon: 80.55 },
  { id: 'Suryapet', lat: 17.14, lon: 79.62 },
  { id: 'Kondapalli', lat: 16.62, lon: 80.52 },
  { id: 'Kolleru', lat: 16.62, lon: 81.20 },
  { id: 'Wyra', lat: 17.20, lon: 80.35 },
  { id: 'C', lat: 16.75, lon: 80.55 },
  { id: 'TG_Khammam', lat: 17.12, lon: 80.05 },
  { id: 'ROAD', lat: 16.90, lon: 80.30 },
  { id: 'Dendukuru', lat: 16.912078, lon: 80.40102 },
  { id: 'Penuganchiprolu', lat: 16.88711, lon: 80.24327 },
];

function wellsNear(lat, lon) {
  return Array.from({ length: 6 }, (_, i) => ({
    name: `W${i}`, d: 1 + i, lat, lon,
    latest: { depth: 8 + i * 0.2, t: '2026-05-15' },
    deepest: { depth: 40 }, dry_est: 12, age_days: 30,
    raw: [2016, 2017, 2018, 2019, 2020, 2021].map(y => ({ t: `${y}-05-15`, depth: 8 + (y - 2016) * 0.3 })),
  }));
}

function liveFor(p) {
  const cat = gwCategoryAt(p.lon, p.lat);
  const lead = nearest33kvSubstation([p.lon, p.lat], { maxKm: 15 });
  return {
    place: { state: p.lat > 17.5 || (p.lon < 79.5 && p.lat > 17) ? 'Telangana' : 'Andhra Pradesh', district: p.id },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.45 }])) },
    gw: { stations: wellsNear(p.lat, p.lon), category: cat || { category: 'safe' } },
    flood: { occurrencePct: 0, hand: 9, drainDistanceKm: 3 },
    osm: {
      roads: [{ d: 0.5, class: 'primary', highway: 'primary' }],
      water: [{ d: 1.5, kind: 'canal', name: 'canal' }],
      villages: [{ d: 1.8, name: 'village', kind: 'village' }],
      substations: lead ? [{ name: lead.name, d: lead.roadKm / 1.35, voltages_kv: [lead.voltageKv], voltage_kv: lead.voltageKv, kind: 'substation' }] : [],
      lines: [],
      parts: { roads: { ok: true }, places: { ok: true }, power: { ok: true } },
    },
    landcoverAtPin: { class: 40, label: 'cropland' },
  };
}

function analysisFor(p) {
  return {
    pt: [p.lon, p.lat],
    tapoff: { d: p.id === 'A' || p.id === 'Penuganchiprolu' ? 0.8 : 12, f: { properties: { status: 'planned', name: 'IP' } } },
    cgs: { d: 25 }, cng: { d: 15 }, cng50: 3, mother: { d: 20 },
    ga: { code: '5.06', residual_tpd: 20, name: 'GA' },
    cascadeOutlets: Array.from({ length: 3 }, (_, i) => ({ d: 12 + i * 8, type: 'cng', name: `O${i}`, absorptionKgDay: 1000 })),
  };
}

const rows = [];
for (const p of PINS) {
  const live = liveFor(p);
  const an = analysisFor(p);
  const A = evaluateSite({ tpd: 15, scoringModel: '9.0', pinLandClass: 40 }, live, an, null, {});
  const power = nearest33kvSubstation([p.lon, p.lat], { maxKm: 15 });
  const water = gwCategoryAt(p.lon, p.lat);
  const score = A.score?.score ?? null;
  const margin = A.economics?.marginKg ?? A.basisEconomics?.marginKg ?? null;
  const verdict = A.decision?.feasibility?.outcome || A.decision?.title || null;
  const route = A.basisRoute || A.score?.strategy?.bestRoute || null;
  const gateFail = A.score?.gates?.some(g => g.ok === false || g.status === 'fail') || false;
  rows.push({
    id: p.id, lat: p.lat, lon: p.lon, label: p.label || p.id,
    score, marginKg: margin, verdict, route,
    powerResolved: !!power, waterResolved: !!water?.category,
    gateFail,
  });
  console.log([p.id, score?.toFixed?.(1) ?? score, margin?.toFixed?.(2) ?? margin, verdict, route,
    power ? 'power✓' : 'power✗', water?.category ? 'water✓' : 'water✗'].join('\t'));
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify({ asOf: new Date().toISOString(), rows }, null, 2));
console.error('wrote', outPath, rows.length);
