/**
 * Model 9.0.2 — pick golden pins on WorldCover cropland (class 40).
 * For each audit town (except Kolleru): nearest cropland 3–8 km from town centre,
 * ≥500 m from buildings/residential/Open Buildings, ≤2 km from a paved road.
 * Keeps Kolleru; adds deliberate Guntur_centre that must fail setback.
 *
 * Usage: node scripts/pick-golden-farmland-pins.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GET as landGET } from '../api/landcover.js';
import { GET as osmGET } from '../api/osm.js';
import { coverAt } from '../src/land-intelligence.js';
import { loadOpenBuildingsNear } from './lib/open-buildings-tiles.mjs';
import { isAllWeatherRoad, nearestAllWeatherKm } from '../src/site-gates.js';
import { habitationDistance } from '../src/habitation.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const OUT = path.join(WEB, 'tests/golden/pins.json');

const TOWNS = [
  { id: 'A', lat: 16.883371, lon: 80.249547, label: 'MLV-7 / Pin A' },
  { id: 'Khammam', lat: 17.2473, lon: 80.1514 },
  { id: 'Tiruvuru', lat: 17.0956, lon: 80.6100 },
  { id: 'Suryapet', lat: 17.1405, lon: 79.6200 },
  { id: 'Kondapalli', lat: 16.6200, lon: 80.5400 },
  { id: 'Anantapur', lat: 14.6819, lon: 77.6006 },
  { id: 'Adilabad', lat: 19.6641, lon: 78.5320 },
  { id: 'Guntur', lat: 16.3067, lon: 80.4365 },
  { id: 'Shaligouraram', lat: 17.2924, lon: 79.4022 },
  { id: 'Kadiri', lat: 14.1716, lon: 78.1722 },
  { id: 'Korutla', lat: 18.8219, lon: 78.7119 },
  { id: 'Madhira', lat: 16.9200, lon: 80.3700 },
  { id: 'Nellore', lat: 14.4426, lon: 79.9865 },
  // Shamshabad (airport peri-urban) has no cropland 3–8 km clearing 500 m Open Buildings.
  // Tandur is the rural substitute on the Hyderabad-west / Vikarabad audit corridor.
  { id: 'Tandur', lat: 17.257, lon: 77.577, label: 'Tandur (Shamshabad corridor)' },
];

const KOLLERU = { id: 'Kolleru', lat: 16.6200, lon: 81.2000, rule: 'keep lake pin (land-use fail)' };
const GUNTUR_CENTRE = {
  id: 'Guntur_centre', lat: 16.3067, lon: 80.4365,
  townLat: 16.3067, townLon: 80.4365,
  rule: 'deliberate town-centre pin — must fail building setback',
  label: 'Guntur town centre (setback fail)',
};

const RULE = 'nearest WorldCover cropland (class 40) 3–8 km from town centre, ≥500 m from buildings/residential/Open Buildings, ≤2 km paved road';

function haversineKm(a, b) {
  const R = 6371, toR = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toR, dLon = (b[0] - a[0]) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toR) * Math.cos(b[1] * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

async function api(handler, kind, lat, lon, extra = '') {
  const url = `http://local/api/${kind}?lat=${lat}&lon=${lon}${extra}`;
  const res = await handler(new Request(url));
  const body = await res.json();
  if (!res.ok || body.error) throw new Error(`${kind}: ${body.error || res.status}`);
  return body;
}

function sampleCroplandCandidates(town, land, { minKm = 3, maxKm = 8, stepDeg = 0.008 } = {}) {
  const out = [];
  if (!land?.grid) return out;
  const tpt = [town.lon, town.lat];
  for (let lat = town.lat - maxKm / 111.32; lat <= town.lat + maxKm / 111.32; lat += stepDeg) {
    const cos = Math.cos(lat * Math.PI / 180);
    for (let lon = town.lon - maxKm / (111.32 * cos); lon <= town.lon + maxKm / (111.32 * cos); lon += stepDeg) {
      const d = haversineKm(tpt, [lon, lat]);
      if (d < minKm || d > maxKm) continue;
      const cls = coverAt([lon, lat], land);
      if (cls !== 40) continue;
      out.push({ lat: +lat.toFixed(6), lon: +lon.toFixed(6), townKm: +d.toFixed(3) });
    }
  }
  out.sort((a, b) => a.townKm - b.townKm);
  return out;
}

function dwellingClearKm(pt, osm, openBuildings) {
  const live = {
    osm: {
      buildings: osm?.buildings || [],
      residential: osm?.residential ? [osm.residential] : [],
      places: (osm?.places || []).filter(p => /^(city|town|village|hamlet|suburb|neighbourhood|isolated_dwelling)$/.test(p.place || p.kind || '')),
      villages: [],
      parts: osm?.parts,
    },
    openBuildings,
  };
  live.osm.villages = live.osm.places;
  const H = habitationDistance(pt, live);
  return H;
}

async function scoreCandidate(c) {
  const [osm] = await Promise.all([
    api(osmGET, 'osm', c.lat, c.lon, '&parts=places,roads').catch(e => ({ error: e.message })),
  ]);
  if (osm.error) return { ok: false, reason: `osm: ${osm.error}` };
  const openBuildings = loadOpenBuildingsNear(c.lon, c.lat, { maxKm: 1.5 });
  const H = dwellingClearKm([c.lon, c.lat], osm, openBuildings);
  // Pin-pick rule: ≥500 m from buildings / residential / Open Buildings (place alone OK).
  if (H.basis && H.basis !== 'place' && Number.isFinite(H.km) && H.km < 0.5) {
    return { ok: false, reason: `dwelling ${H.basis} ${H.km} km`, H, osm, openBuildings };
  }
  const roadKm = nearestAllWeatherKm(osm);
  if (!(roadKm != null && roadKm <= 2)) {
    return { ok: false, reason: `road ${roadKm}`, H, osm, openBuildings };
  }
  // Prefer a candidate that still has a road object we recognise.
  const roads = (osm.roads || []).map(r => r.nearest || r);
  const paved = roads.find(r => isAllWeatherRoad(r));
  if (!paved && roadKm > 2) return { ok: false, reason: 'no paved road', H, osm, openBuildings };
  return { ok: true, H, osm, openBuildings, roadKm };
}

async function pickForTown(town) {
  console.error(`\nPicking farmland for ${town.id} @ ${town.lat},${town.lon}…`);
  const land = await api(landGET, 'landcover', town.lat, town.lon);
  const passes = [
    { minKm: 3, maxKm: 8, stepDeg: 0.008 },
    { minKm: 3, maxKm: 8, stepDeg: 0.004 },
  ];
  const seen = new Set();
  let tried = 0;
  for (const pass of passes) {
    const candidates = sampleCroplandCandidates(town, land, pass)
      .filter(c => { const k = `${c.lat},${c.lon}`; if (seen.has(k)) return false; seen.add(k); return true; });
    console.error(`  pass step=${pass.stepDeg}: ${candidates.length} new cropland samples`);
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      tried++;
      try {
        const s = await scoreCandidate(c);
        if (!s.ok) {
          if (tried <= 12 || tried % 15 === 0) console.error(`  skip ${c.lat},${c.lon} (${c.townKm} km): ${s.reason}`);
          continue;
        }
        console.error(`  ✓ ${c.lat},${c.lon} townKm=${c.townKm} dwelling=${s.H.basis}@${s.H.km} road=${s.roadKm}`);
        return {
          id: town.id,
          lat: c.lat,
          lon: c.lon,
          townLat: town.lat,
          townLon: town.lon,
          townKm: c.townKm,
          label: town.label || town.id,
          rule: RULE,
          pick: {
            dwellingBasis: s.H.basis || null,
            dwellingKm: s.H.km ?? null,
            roadKm: s.roadKm,
          },
        };
      } catch (e) {
        console.error(`  candidate error: ${e.message}`);
      }
    }
  }
  throw new Error(`No farmland pin found for ${town.id} after ${tried} tries`);
}

async function main() {
  const pins = [];
  for (const town of TOWNS) {
    pins.push(await pickForTown(town));
  }
  pins.push({ ...KOLLERU, townLat: KOLLERU.lat, townLon: KOLLERU.lon });
  pins.push(GUNTUR_CENTRE);

  const doc = {
    _about: 'Model 9.0.2 audit golden set — farmland pins (class 40) + Kolleru lake + Guntur_centre setback fail. CI replays fixtures; ≥10 gate-passing pins; Spearman ≥ 0.6.',
    asOf: new Date().toISOString().slice(0, 10),
    rule: RULE,
    pins,
  };
  fs.writeFileSync(OUT, JSON.stringify(doc, null, 2));
  console.error(`\nWrote ${pins.length} pins → ${OUT}`);
}

main().catch(e => { console.error(e); process.exit(1); });
