#!/usr/bin/env node
// Converts the research data in ../data (data.json + GOBARdhan CSVs) into
// GeoJSON files under public/data, one per map layer.
//
//   npm run data                         # reads ../data (the research folder)
//   RESEARCH_DIR=/path/to/CBG-Gas-Research npm run data
//
// Re-run after scripts/make_data.py or scripts/gobardhan_extract.py change the
// research data, then commit public/data and redeploy.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..');
const RESEARCH = path.resolve(process.env.RESEARCH_DIR || path.join(ROOT, '..'));
const DATA = path.join(RESEARCH, 'data');
const GB = path.join(DATA, 'gobardhan');
const OUT = path.resolve(process.env.DATA_OUT_DIR || path.join(ROOT, 'public', 'data'));
fs.mkdirSync(OUT, { recursive: true });

// ---------- helpers ----------
function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift();
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
const readCSV = f => parseCSV(fs.readFileSync(f, 'utf8'));
const num = v => (v === '' || v == null || isNaN(+v) ? null : +v);
const bool = v => /^(true|yes|1)$/i.test(String(v));
const pt = (lon, lat, properties) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [+(+lon).toFixed(6), +(+lat).toFixed(6)] }, properties });
const fc = features => ({ type: 'FeatureCollection', features });
const write = (name, obj) => {
  fs.writeFileSync(path.join(OUT, name), JSON.stringify(obj));
  const n = obj.features ? obj.features.length : Object.keys(obj).length;
  console.log(`  ${name.padEnd(22)} ${n}`);
  return n;
};
const gaCode = g => (String(g || '').match(/(\d+\.\d+)\s*$/) || [])[1] || '';
const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null));

// ---------- research data.json ----------
const D = JSON.parse(fs.readFileSync(path.join(DATA, 'data.json'), 'utf8'));
const base = (f, i, extra = {}) => clean({
  id: `${f.k}-${i}`, name: f.n, operator: f.o, ga: f.g, ga_code: gaCode(f.g), status: f.s,
  precision: f.p, notes: f.t, ...extra,
});
const by = k => D.features.map((f, i) => [f, i]).filter(([f]) => f.k === k);

console.log(`Reading ${DATA}`);
const counts = {};

// candidate sites
// Built-in candidate sites (A/B/C). Reference points such as town centres are not sites.
const sites = []; // Candidate sites are private browser-local records, never bundled.
counts.sites = write('sites.geojson', fc(sites));

counts.cgs = write('cgs.geojson', fc(by('cgs').map(([f, i]) => pt(f.lon, f.lat, base(f, i)))));
counts.mother = write('mother.geojson', fc(by('mother').map(([f, i]) => pt(f.lon, f.lat, base(f, i)))));
counts.infra = write('infra.geojson', fc(by('pipe').map(([f, i]) => pt(f.lon, f.lat, base(f, i)))));
counts.cng = write('cng.geojson', fc([...by('cng_op'), ...by('cng_wip')].map(([f, i]) =>
  pt(f.lon, f.lat, base(f, i, { stage: f.k === 'cng_op' ? 'Operational' : 'Under construction' })))));

// pipelines (routes are [name, [[lat,lon],...]])
counts.pipelines = write('pipelines.geojson', fc(D.routes.map(([name, pts], i) => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: pts.map(([la, lo]) => [lo, la]) },
  properties: { id: `pipe-${i}`, name, operator: /GITL/.test(name) ? 'GITL / IOCL' : 'Pipeline Infrastructure Ltd (PIL)', precision: 'Schematic: straight segments through official valve/tap-off points' },
}))));

// ---------- GOBARdhan ----------
const clusters = readCSV(path.join(GB, 'gobardhan_clusters_aptg.csv'));
counts.ipsv = write('ipsv.geojson', fc(clusters.filter(c => num(c.lat) && num(c.lng)).map(c => pt(c.lng, c.lat, clean({
  id: c.code, code: c.code, name: c.name, state: c.state, district: c.district,
  tapoff: bool(c.tapOffAvailable), tapoff_label: bool(c.tapOffAvailable) ? 'Tap-off listed; acceptance unconfirmed' : 'No tap-off listed',
  status: c.status, network: c.pipelineNetwork, pipeline: c.pipelineName, operator: c.gridPipelineOperator,
  member_plants: num(c.memberPlantCount), plants_75km: num(c.plants_within_75km), tpd_75km: num(c.tpd_within_75km),
  operational_75km: num(c.operational_within_75km), nearest_plant: c.nearest_plant.replace(/^P-[A-Z0-9]+-/, ''), nearest_plant_km: num(c.nearest_plant_km),
  cluster_id: c.clusterId, precision: 'GOBARdhan portal',
})))));

const plants = readCSV(path.join(GB, 'gobardhan_plants_india.csv'));
counts.plants = write('plants.geojson', fc(plants.filter(p => num(p.lat) && num(p.lng)).map(p => pt(p.lng, p.lat, clean({
  id: p.plantId, code: p.plantId, name: p.name.replace(/^P-[A-Z0-9]+-/, ''), state: p.state, district: p.district,
  tehsil: p.tehsil, village: p.village, pincode: p.pincode, address: p.address, status: p.status.replace(/_/g, ' '),
  tpd: num(p.capacityTpd), feedstock: p.feedstockCategory, ga_code: p.gaId, ga: p.gaName,
  cluster_status: p.clusterStatus, nearest_tapoff: p.nearest_tapoff_ipsv, nearest_tapoff_code: p.nearest_tapoff_code,
  nearest_tapoff_pipeline: p.nearest_tapoff_pipeline, nearest_tapoff_km: num(p.nearest_tapoff_km),
  precision: 'GOBARdhan portal',
})))));

// GOBARdhan public feature types (KVK today). Registry: shared/gobardhan-features.js
const KVK_CSV = path.join(GB, 'gobardhan_kvks_india.csv');
if (fs.existsSync(KVK_CSV)) {
  const kvks = readCSV(KVK_CSV);
  counts.kvks = write('kvks.geojson', fc(kvks.filter(k => num(k.lat) && num(k.lng)).map(k => pt(k.lng, k.lat, clean({
    id: k.id, name: k.name, address: k.address, district: k.district, state: k.state, pincode: k.pincode,
    host: k.host, host_abbr: k.host_abbr, mapped_plants: num(k.mapped_plant_count),
    linked_label: (num(k.mapped_plant_count) || 0) > 0 ? 'Linked to CBG plant(s)' : 'No CBG plant link yet',
    primary_plant: k.primary_plant, primary_plant_id: k.primary_plant_id, primary_plant_km: num(k.primary_plant_km),
    mapped_plant_ids: k.mapped_plant_ids, precision: k.location_precision || 'GOBARdhan public KVK locator',
    location_precision: k.location_precision || 'GOBARdhan public KVK locator', category: 'Krishi Vigyan Kendra',
  })))));
} else {
  counts.kvks = write('kvks.geojson', fc([]));
}

const links = readCSV(path.join(GB, 'gobardhan_cluster_plant_links_aptg.csv'));
counts.links = write('links.geojson', fc(links.filter(l => num(l.cluster_lat) && num(l.plant_lat)).map(l => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: [[+l.cluster_lng, +l.cluster_lat], [+l.plant_lng, +l.plant_lat]] },
  properties: { cluster: l.cluster_code, plant: l.plantId, km: num(l.distance_km), tpd: num(l.capacityTpd) },
}))));

const ga = {};
for (const g of readCSV(path.join(GB, 'gobardhan_ga_capacity_india.csv'))) ga[g.gaId] = clean({
  id: g.gaId, name: g.gaName, state: g.stateName, cgd: g.cgdEntityName, ga_tpd: num(g.gaCapacityTpd),
  intake_tpd: num(g.intakeCapacityTpd), committed_tpd: num(g.committedOfftakeTpd), residual_tpd: num(g.residualCapacityTpd),
  category: g.category,
});
counts.ga = write('ga.json', ga);

// Feasibility reference points (mills, substations, irrigation). Only rows with coordinates are mapped.
const FEAS = path.join(DATA, 'feasibility', 'local_sources.csv');
if (fs.existsSync(FEAS)) {
  const rows = readCSV(FEAS);
  counts.local_sources = write('local_sources.geojson', fc(rows.filter(r => num(r.lat) && num(r.lon)).map((r, i) => pt(r.lon, r.lat, clean({
    id: `src-${i}`, kind: r.type, name: r.name, operator: r.operator, district: r.district, state: r.state,
    capacity: r.capacity ? `${r.capacity} ${r.unit}` : '', status: r.status, precision: r.precision, source: r.source_url, notes: r.notes,
  })))));
  console.log(`  (${rows.filter(r => !num(r.lat)).length} rows still need coordinates: npm run geocode)`);
} else write('local_sources.geojson', fc([]));

fs.copyFileSync(path.join(DATA, 'states.json'), path.join(OUT, 'states.geojson'));
console.log('  states.geojson         copied');

const prevManifest = fs.existsSync(path.join(OUT, 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'manifest.json'), 'utf8')) : {};
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ ...prevManifest, built: new Date().toISOString(), counts }, null, 1));
console.log('Done → public/data');
