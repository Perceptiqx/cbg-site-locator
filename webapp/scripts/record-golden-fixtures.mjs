/**
 * Model 9.0.2 — record live golden fixtures for the audit pins.
 * Calls the same API handlers the app uses (place, landcover, groundwater, osm, flood)
 * and builds offtake analysis from public GeoJSON layers. Attaches Open Buildings
 * from precomputed neighbourhood tiles when present.
 *
 * Usage (from webapp/): npm run golden:record
 * Re-record only via this explicit script — CI never hits live sources.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIndex, analyse, gaFromPlace } from '../src/analysis.js';
import { coverAt } from '../src/land-intelligence.js';
import { GET as placeGET } from '../api/place.js';
import { GET as landGET } from '../api/landcover.js';
import { GET as gwGET } from '../api/groundwater.js';
import { GET as osmGET } from '../api/osm.js';
import { loadOpenBuildingsNear } from './lib/open-buildings-tiles.mjs';
import { habitationDistance } from '../src/habitation.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const WEB = path.resolve(HERE, '..');
const PINS = JSON.parse(fs.readFileSync(path.join(WEB, 'tests/golden/pins.json'), 'utf8')).pins;
const OUT_DIR = path.join(WEB, 'test/golden/fixtures');
const PUBLIC = path.join(WEB, 'public/data');

async function api(handler, kind, lat, lon, extra = '') {
  const url = `http://local/api/${kind}?lat=${lat}&lon=${lon}${extra}`;
  const res = await handler(new Request(url));
  const body = await res.json();
  if (!res.ok || body.error) throw new Error(`${kind}: ${body.error || res.status}`);
  return body;
}

function loadLayer(id) {
  const p = path.join(PUBLIC, `${id}.geojson`);
  if (!fs.existsSync(p)) return { type: 'FeatureCollection', features: [] };
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function loadApp() {
  const ga = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'ga.json'), 'utf8'));
  const states = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'states.geojson'), 'utf8')).features || [];
  const raw = {
    ipsv: loadLayer('ipsv'),
    cng: loadLayer('cng'),
    cgs: loadLayer('cgs'),
    mother: loadLayer('mother'),
    plants: loadLayer('plants'),
  };
  return { raw, states, ga };
}

function slimParts(parts) {
  if (!parts) return null;
  const out = {};
  for (const [k, v] of Object.entries(parts)) {
    out[k] = {
      ok: !!v?.ok,
      fromSnapshot: !!v?.fromSnapshot,
      source: v?.source || null,
      step: v?.step || null,
      error: v?.error || null,
      limited: !!v?.limited,
    };
  }
  return out;
}

function roadRow(r) {
  const n = r?.nearest || r;
  return {
    d: n.d ?? r.d,
    class: n.class || n.highway || r.class,
    highway: n.highway || n.class || r.highway,
    surface: n.surface || r.surface || null,
    name: n.name || r.name || r.label || null,
    paved: n.paved ?? r.paved,
    label: r.label || null,
  };
}

function trimOsm(osm) {
  if (!osm) return null;
  const roadsRaw = (osm.roads || []).flatMap(r => (r?.nearest ? [roadRow(r)] : [roadRow(r)]));
  return {
    fetched: osm.fetched,
    parts: slimParts(osm.parts),
    roads: roadsRaw.slice(0, 40),
    water: (osm.water || []).slice(0, 40).map(w => ({
      d: w.d, kind: w.kind || w.waterway || w.natural, name: w.name,
    })),
    places: (osm.places || []).slice(0, 40).map(v => ({
      d: v.d, name: v.name, place: v.place, kind: v.place || v.kind, at: v.at || v.c,
    })),
    villages: (osm.places || osm.villages || []).slice(0, 40).map(v => ({
      d: v.d, name: v.name, kind: v.place || v.kind, at: v.at || v.c,
    })),
    buildings: (osm.buildings || []).slice(0, 40).map(b => ({
      d: b.d, name: b.name, at: b.at || b.c, areaM2: b.areaM2 ?? null,
      building: b.building || null, source: b.source || 'OSM building=*', step: b.step || 'live',
    })),
    residential: osm.residential && osm.residential.basis !== 'habitation_grid' ? {
      d: osm.residential.d, at: osm.residential.at, name: osm.residential.name,
      basis: osm.residential.basis || 'residential',
    } : null,
    habitation: Array.isArray(osm.habitation) ? osm.habitation.slice(0, 80) : null,
    habitationNearest: osm.habitationNearest || null,
    substations: (osm.substations || []).slice(0, 30).map(s => ({
      d: s.d, name: s.name, voltage_kv: s.voltage_kv, voltages_kv: s.voltages_kv,
      kind: 'substation', at: s.at || s.c,
    })),
    lines: (osm.powerLines || osm.lines || []).slice(0, 30).map(l => ({
      d: l.d, name: l.name, voltage_kv: l.voltage_kv, voltages_kv: l.voltages_kv,
    })),
  };
}

function trimGw(gw) {
  if (!gw) return null;
  return {
    radius_km: gw.radius_km,
    sources: gw.sources,
    category: gw.category || null,
    stations: (gw.stations || []).slice(0, 24).map(s => ({
      name: s.name, d: s.d, lat: s.lat, lon: s.lon, source: s.source,
      latest: s.latest, deepest: s.deepest, dry_est: s.dry_est,
      age_days: s.age_days, raw: (s.raw || []).slice(-12), qc: s.qc,
    })),
  };
}

function trimLand(land) {
  if (!land) return null;
  // Never persist the full 512² raster — pin class is sampled separately.
  return {
    schema: land.schema,
    source: land.source,
    source_url: land.source_url,
    year: land.year,
    checked_at: land.checked_at,
    byRadius: land.byRadius,
    near1500Builtup: land.near1500Builtup,
    resM: land.resM,
    class_note: land.class_note,
    radii: land.radii,
    providerFailures: land.providerFailures,
  };
}

/** Sample ESA/IO class at the pin; retry once if the raster was aborted. */
async function pinLandClass(lat, lon, land) {
  let cls = land?.grid ? coverAt([lon, lat], land) : null;
  if (cls != null) return cls;
  try {
    const retry = await api(landGET, 'landcover', lat, lon, `&refresh=${Date.now()}`);
    if (retry?.grid) cls = coverAt([lon, lat], retry);
  } catch { /* keep null */ }
  return cls ?? null;
}

function trimFlood(flood) {
  if (!flood) return null;
  return {
    occurrencePct: flood.occurrencePct, hand: flood.hand,
    drainDistanceKm: flood.drainDistanceKm, source: flood.source,
    source_url: flood.source_url, error: flood.error,
  };
}

function slimFeature(hit) {
  if (!hit?.f) return hit ? { d: hit.d, f: null } : null;
  const p = hit.f.properties || {};
  return {
    d: hit.d,
    f: {
      type: 'Feature',
      geometry: hit.f.geometry?.type === 'Point' ? hit.f.geometry : { type: 'Point', coordinates: hit.f.geometry?.coordinates || null },
      properties: {
        id: p.id, name: p.name, code: p.code, status: p.status, tapoff: p.tapoff,
        network: p.network, operator: p.operator, ga_code: p.ga_code, stage: p.stage,
      },
    },
  };
}

function analysisPayload(an) {
  return {
    pt: an.pt,
    state: an.state,
    score: an.score,
    ga: an.ga,
    gaOptions: an.gaOptions,
    tapoff: slimFeature(an.tapoff),
    cgs: slimFeature(an.cgs),
    cng: slimFeature(an.cng),
    mother: slimFeature(an.mother),
    cng25: (an.cng25 || []).length,
    cng50: an.cng50,
    cascadeOutlets: (an.cascadeOutlets || []).slice(0, 80),
    cascadePlants: (an.cascadePlants || []).slice(0, 120),
    // Keep empty array (not a count) so competition.js can filter.
    plants75: [],
    plants75Count: (an.plants75 || []).length,
    plants75Tpd: an.plants75Tpd,
    tapCluster: an.tapCluster,
  };
}

async function recordPin(p, app) {
  const lat = p.lat, lon = p.lon;
  console.error(`Recording ${p.id} @ ${lat},${lon}…`);
  const [place, land, gw, osm, flood] = await Promise.all([
    api(placeGET, 'place', lat, lon).catch(e => ({ error: e.message })),
    api(landGET, 'landcover', lat, lon).catch(e => ({ error: e.message })),
    api(gwGET, 'groundwater', lat, lon, '&r=50&v=4').catch(e => ({ error: e.message })),
    api(osmGET, 'osm', lat, lon, '&parts=power,places,roads,water').catch(e => ({ error: e.message })),
    api(landGET, 'landcover', lat, lon, '&kind=flood').catch(e => ({ error: e.message })),
  ]);

  const landOk = land && !land.error ? trimLand(land) : null;
  const pinClass = await pinLandClass(lat, lon, land && !land.error ? land : null);
  const osmOk = osm && !osm.error ? trimOsm(osm) : null;
  // Normalise villages for habitationDistance — prefer real place=* nodes.
  if (osmOk) {
    const placeNodes = (osmOk.places || []).filter(v =>
      /^(city|town|village|hamlet|suburb|neighbourhood|isolated_dwelling)$/.test(v.place || v.kind || ''));
    osmOk.villages = placeNodes.length
      ? placeNodes.map(v => ({ d: v.d, name: v.name, kind: v.place || v.kind, at: v.at }))
      : (osmOk.places || []).map(v => ({ d: v.d, name: v.name, kind: v.place || v.kind, at: v.at }));
  }
  const openBuildings = loadOpenBuildingsNear(lon, lat, { maxKm: 2 });

  const gaHint = place && !place.error ? gaFromPlace(place, [lon, lat]) : null;
  const an = analyse([lon, lat], gaHint?.code, gaHint?.how);
  const live = {
    place: place && !place.error ? place : null,
    land: landOk,
    gw: gw && !gw.error ? trimGw(gw) : null,
    flood: flood && !flood.error ? trimFlood(flood) : null,
    osm: osmOk,
    openBuildings,
    buildings: { nearest: openBuildings },
    landcoverAtPin: pinClass != null ? { class: pinClass, label: String(pinClass) } : null,
    err: {
      place: place?.error || null,
      land: land?.error || null,
      gw: gw?.error || null,
      osm: osm?.error || null,
      flood: flood?.error || null,
    },
  };
  const setback = habitationDistance([lon, lat], live);

  return {
    id: p.id,
    lat, lon,
    label: p.label || p.id,
    rule: p.rule || null,
    townLat: p.townLat ?? null,
    townLon: p.townLon ?? null,
    setbackSource: setback.basis || null,
    setbackKm: setback.km ?? null,
    setbackName: setback.name || null,
    recordedAt: new Date().toISOString(),
    sources: {
      place: 'Nominatim via /api/place',
      land: 'Esri Sentinel-2 annual land cover via /api/landcover',
      groundwater: 'CGWB / India-WRIS / NWDP / APWRIMS via /api/groundwater',
      osm: 'OSM snapshots + Overpass via /api/osm (buildings + residential + places)',
      openBuildings: 'Google Open Buildings v3 (precomputed neighbourhood tiles, conf ≥ 0.75)',
      flood: 'JRC / DEM via /api/landcover?kind=flood',
      offtake: 'webapp/public/data/{ipsv,cng,cgs,mother,plants,ga}.json',
    },
    live,
    analysis: analysisPayload(an),
  };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const app = loadApp();
  buildIndex(app);
  const index = [];
  for (const p of PINS) {
    const fix = await recordPin(p, app);
    const dest = path.join(OUT_DIR, `${p.id}.json`);
    fs.writeFileSync(dest, JSON.stringify(fix));
    console.error('  wrote', dest, 'landClass=', fix.live.landcoverAtPin?.class,
      'roads=', fix.live.osm?.roads?.length ?? 0,
      'wells=', fix.live.gw?.stations?.length ?? 0,
      'tap=', fix.analysis.tapoff?.d?.toFixed?.(1));
    index.push({ id: p.id, file: `${p.id}.json`, lat: p.lat, lon: p.lon });
  }
  fs.writeFileSync(path.join(OUT_DIR, 'index.json'), JSON.stringify({ asOf: new Date().toISOString(), pins: index }, null, 2));
  console.error('Done', index.length, 'fixtures →', OUT_DIR);
}

main().catch(e => { console.error(e); process.exit(1); });
