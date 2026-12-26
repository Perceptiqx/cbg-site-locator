// Prompt B: Napier H3 grid → feedstock need, ring numbers, procurement zone, villages, competition, score inputs.
import { cellToBoundary, latLngToCell, gridDisk } from 'h3-js';
import { km } from './lib/geo.js';
import { distanceWeight, napierFeedOverlap, statusWeight, competitorPlants, ownProjectSet } from './competition.js';
import { COMPETITION_RADIUS_KM, NAPIER_MILL_PRICE, NAPIER_T_PER_T_CBG } from './config/model-config.js';
import { haulPerTPerKm } from './napier-book.js';
import { normaliseInputs } from './engine.js';
import LIBRARY from '../public/data/feedstock_library.json' with { type: 'json' };
import { siteFetch } from './lib/request-queue.js';

export const NAPIER_GRID_VERSION = 'napier-grid-b-1.0';
export const RING_KM = [10, 15, 20, 25];
export { CLASS_COLORS } from './napier-colors.js';
import { CLASS_COLORS } from './napier-colors.js';

const HAUL_INR_T_KM = LIBRARY.globals.haul_cost_inr_per_t_km?.value ?? 12;
const ROAD_FACTOR = LIBRARY.globals.road_circuity_factor?.value ?? NAPIER_MILL_PRICE.roadFactor ?? 1.35;
const BASE_YIELDS = [150, 100, 60];

const fin = Number.isFinite;
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const num = (v, d = 0) => (fin(+v) ? +v : d);

/** Mass-balance need: t/yr = ratio × tpd × days × (1 + loss%). Acres = need / base yield. */
export function feedstockNeed(raw = {}) {
  const I = normaliseInputs(raw);
  const ratio = I.napierRatio || NAPIER_T_PER_T_CBG || 28.6;
  const tpd = (I.tpd || 15) * (I.napierShare ?? 100) / 100;
  // Prompt B: storage/handling loss is an input (default 10%). Model 8.7 forces I.loss=0 for silage-in-ratio;
  // prefer explicit napierLossPct, else fall back to 10 when loss was zeroed by the engine.
  const lossPct = fin(+raw.napierLossPct) ? +raw.napierLossPct
    : (fin(+I.napierLossPct) ? +I.napierLossPct
      : (I.loss > 0 ? I.loss : 10));
  const days = I.days || 330;
  const tYr = ratio * tpd * days * (1 + lossPct / 100);
  const acresAt = y => (y > 0 ? tYr / y : null);
  return {
    ratio, tpd, days, lossPct, tYr,
    acresNeeded: acresAt(150),
    acresAt: Object.fromEntries(BASE_YIELDS.map(y => [y, acresAt(y)])),
  };
}

export function isSuitableClass(c) {
  return c === 'green' || c === 'amber';
}

/** Road km from plant to cell centre. */
export function cellRoadKm(pt, cell, roadFactor = ROAD_FACTOR) {
  return km(pt, [cell.lon, cell.lat]) * roadFactor;
}

/** Delivered ₹/t = farm-gate + haul ₹/t-km × road km (Prompt B ranking key). */
export function cellDeliveredCost(cell, pt, I = {}, farmGate = null, haulInrTKm = HAUL_INR_T_KM) {
  const roadKm = cellRoadKm(pt, cell);
  const gate = fin(farmGate) ? farmGate : Math.max(0, (NAPIER_MILL_PRICE.deliveredInrPerT || 1100) - haulPerTPerKm(normaliseInputs(I)) * (NAPIER_MILL_PRICE.referenceRadiusKm || 17.5));
  const haulRate = fin(+I.haulInrTKm) ? +I.haulInrTKm : haulInrTKm;
  return { roadKm, farmGate: gate, haulInrTKm: haulRate, deliveredPerT: gate + haulRate * roadKm };
}

/** Weighted suitable acres (green+amber) and expected t/yr at a yield key. */
export function cellSuitableAcres(cell) {
  if (!isSuitableClass(cell.class)) return 0;
  return num(cell.cropland_acres) * num(cell.suitability);
}

export function cellExpectedT(cell, yieldKey = 150) {
  if (!isSuitableClass(cell.class)) return 0;
  const y = cell.expected_t_per_acre?.[String(yieldKey)] ?? cell.expected_t_per_acre?.[yieldKey];
  if (fin(y)) return num(cell.cropland_acres) * y;
  return num(cell.cropland_acres) * num(cell.suitability) * yieldKey;
}

/**
 * Competition reduction on a cell: max distance-weight × status × Napier-overlap among counted
 * competitors whose 100 km catchment covers the cell centre (Prompt B item 6).
 */
export function cellCompetitionShare(cell, plants, I = {}, radiusKm = COMPETITION_RADIUS_KM) {
  const own = ownProjectSet(I);
  let share = 0;
  for (const p of plants || []) {
    if (!p || own.has(p.id)) continue;
    const d = fin(p.dCell) ? p.dCell : km([cell.lon, cell.lat], [p.lon, p.lat]);
    if (!(d <= radiusKm)) continue;
    const w = distanceWeight(d, radiusKm) * statusWeight(p.status) * napierFeedOverlap(p.feedstock);
    if (w > share) share = w;
  }
  return clamp(share);
}

/** Annotate cells with road km, delivered cost, competition, and effective acres/t after competition. */
export function enrichCells(cells, pt, I = {}, plants = [], yieldKey = 150) {
  const signUpCap = clamp((fin(+I.signUpCapPct) ? +I.signUpCapPct : 15) / 100);
  return (cells || []).map(c => {
    const cost = cellDeliveredCost(c, pt, I);
    const compShare = cellCompetitionShare(c, plants, I);
    const suitableAcres = cellSuitableAcres(c);
    const expectedT = cellExpectedT(c, yieldKey);
    const effectiveAcres = suitableAcres * (1 - compShare);
    const effectiveT = expectedT * (1 - compShare);
    const cappedT = effectiveT * signUpCap;
    return {
      ...c,
      ...cost,
      competitionShare: compShare,
      suitableAcres,
      expectedT,
      effectiveAcres,
      effectiveT,
      cappedT,
      signUpCap,
      village: c.village || c.mandal || 'Unnamed',
      waterSource: waterSourceLabel(c),
    };
  });
}

function waterSourceLabel(c) {
  const canal = num(c.canal_km, 99);
  const sgs = num(c.summer_green_share, 0);
  if (canal <= 2) return `Canal (~${canal.toFixed(1)} km)`;
  if (sgs >= 0.5) return `Summer-green irrigation (${Math.round(sgs * 100)}%)`;
  if (sgs >= 0.15) return `Partial summer-green (${Math.round(sgs * 100)}%)`;
  if (c.gw_category) return `Groundwater (${c.gw_category})`;
  return 'Unassured / rainfed';
}

/** Ring stats at 10/15/20/25 km road distance. */
export function ringStats(enriched, need, rings = RING_KM) {
  const acresNeeded = need.acresNeeded;
  return rings.map(r => {
    const inRing = enriched.filter(c => c.roadKm <= r && isSuitableClass(c.class));
    const suitableAcres = inRing.reduce((s, c) => s + c.effectiveAcres, 0);
    const expectedT = inRing.reduce((s, c) => s + c.effectiveT, 0);
    const coverage = acresNeeded > 0 ? suitableAcres / acresNeeded : null;
    const signUpShare = suitableAcres > 0 ? (acresNeeded * 1.25) / suitableAcres : null;
    const haulDenom = inRing.reduce((s, c) => s + c.effectiveAcres, 0);
    const averageHaulKm = haulDenom > 0
      ? inRing.reduce((s, c) => s + c.roadKm * c.effectiveAcres, 0) / haulDenom
      : null;
    return {
      radiusKm: r,
      suitableAcres,
      expectedT,
      coverage,
      signUpShare,
      signUpBand: signUpBand(signUpShare),
      averageHaulKm,
      nCells: inRing.length,
    };
  });
}

/** Under 10% green, 10–25% amber, over 25% red. */
export function signUpBand(share) {
  if (!fin(share)) return 'unknown';
  if (share < 0.10) return 'green';
  if (share <= 0.25) return 'amber';
  return 'red';
}

/** Score 100 at ≤10% sign-up, 0 at ≥25%. */
export function signUpScore(share) {
  if (!fin(share)) return null;
  if (share <= 0.10) return 1;
  if (share >= 0.25) return 0;
  return clamp(1 - (share - 0.10) / 0.15);
}

/**
 * Procurement zone: rank suitable cells by delivered cost; add until capped expected t ≥ need × 1.25.
 */
export function procurementZone(enriched, need, { reserve = 1.25 } = {}) {
  const targetT = need.tYr * reserve;
  const ranked = enriched
    .filter(c => isSuitableClass(c.class) && c.cappedT > 0)
    .slice()
    .sort((a, b) => a.deliveredPerT - b.deliveredPerT || a.roadKm - b.roadKm);
  const selected = [];
  let got = 0;
  for (const c of ranked) {
    selected.push(c);
    got += c.cappedT;
    if (got >= targetT) break;
  }
  const suitableAcres = selected.reduce((s, c) => s + c.effectiveAcres, 0);
  const waterAssured = selected.length
    ? selected.reduce((s, c) => s + num(c.factors?.water, 0.5) * c.effectiveAcres, 0)
      / Math.max(1e-9, suitableAcres)
    : null;
  const haulDenom = selected.reduce((s, c) => s + c.effectiveAcres, 0);
  const averageHaulKm = haulDenom > 0
    ? selected.reduce((s, c) => s + c.roadKm * c.effectiveAcres, 0) / haulDenom
    : null;
  const signUpShare = suitableAcres > 0 ? (need.acresNeeded * reserve) / suitableAcres : null;
  const competitionShare = selected.length
    ? selected.reduce((s, c) => s + c.competitionShare * c.effectiveAcres, 0) / Math.max(1e-9, suitableAcres)
    : 0;
  let suitW = 0, cropW = 0;
  for (const c of selected) {
    const crop = num(c.cropland_acres, c.suitableAcres);
    suitW += num(c.suitability, 0) * crop;
    cropW += crop;
  }
  return {
    cells: selected,
    targetT,
    gotT: got,
    meetsNeed: got >= targetT,
    suitableAcres,
    avgSuitability: cropW > 0 ? suitW / cropW : null,
    signUpShare,
    signUpBand: signUpBand(signUpShare),
    averageHaulKm,
    waterAssured,
    competitionShare,
    outline: zoneOutline(selected),
  };
}

/** Convex-ish outline: union of cell boundary rings as MultiPolygon (simple: all cell polygons). */
export function zoneOutline(cells) {
  const features = cells.map(c => cellFeature(c, { inZone: 1 }));
  return { type: 'FeatureCollection', features };
}

export function cellFeature(cell, extra = {}) {
  let ring;
  try {
    const bound = cellToBoundary(cell.h3); // [[lat,lon],…]
    ring = bound.map(([lat, lon]) => [lon, lat]);
    if (ring.length && (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1])) {
      ring = [...ring, ring[0]];
    }
  } catch {
    const d = 0.004;
    ring = [[cell.lon - d, cell.lat - d], [cell.lon + d, cell.lat - d], [cell.lon + d, cell.lat + d], [cell.lon - d, cell.lat + d], [cell.lon - d, cell.lat - d]];
  }
  return {
    type: 'Feature',
    properties: {
      h3: cell.h3,
      class: cell.class,
      color: CLASS_COLORS[cell.class] || CLASS_COLORS.grey,
      village: cell.village,
      mandal: cell.mandal,
      district: cell.district,
      cropland_acres: cell.cropland_acres,
      suitability: cell.suitability,
      expected_t_150: cell.expected_t_per_acre?.['150'] ?? cell.expected_t_per_acre?.[150],
      expected_t_100: cell.expected_t_per_acre?.['100'] ?? cell.expected_t_per_acre?.[100],
      expected_t_60: cell.expected_t_per_acre?.['60'] ?? cell.expected_t_per_acre?.[60],
      exclude_reason: cell.exclude_reason || null,
      factor_water: cell.factors?.water,
      factor_ph: cell.factors?.ph,
      factor_ec: cell.factors?.ec,
      factor_texture: cell.factors?.texture,
      factor_drainage: cell.factors?.drainage,
      road_km: cell.roadKm,
      delivered_per_t: cell.deliveredPerT,
      competition_share: cell.competitionShare,
      water_source: cell.waterSource,
      ...extra,
    },
    geometry: { type: 'Polygon', coordinates: [ring] },
  };
}

export function cellsToGeoJSON(enriched, { radiusRoadKm = null } = {}) {
  const list = radiusRoadKm != null
    ? enriched.filter(c => c.roadKm <= radiusRoadKm)
    : enriched;
  return { type: 'FeatureCollection', features: list.map(c => cellFeature(c)) };
}

/** Top villages in the procurement zone by suitable acres then closeness. */
export function startHereVillages(zone, { limit = 10 } = {}) {
  const by = new Map();
  for (const c of zone.cells || []) {
    const key = `${c.village}|${c.mandal || ''}|${c.district || ''}`;
    let g = by.get(key);
    if (!g) {
      g = {
        village: c.village,
        mandal: c.mandal || '',
        district: c.district || '',
        state: c.state || '',
        suitableAcres: 0,
        expectedT: 0,
        roadKmSum: 0,
        roadKmW: 0,
        // Cropland-weighted suitability (not expectedT/suitableAcres — that equals the yield key).
        suitW: 0,
        croplandW: 0,
        waterSource: c.waterSource,
        nCells: 0,
      };
      by.set(key, g);
    }
    g.suitableAcres += c.effectiveAcres;
    g.expectedT += c.effectiveT;
    g.roadKmSum += c.roadKm * c.effectiveAcres;
    g.roadKmW += c.effectiveAcres;
    const crop = num(c.cropland_acres, c.suitableAcres);
    g.suitW += num(c.suitability, 0) * crop;
    g.croplandW += crop;
    g.nCells += 1;
    if (num(c.factors?.water) > num(g._waterF, -1)) {
      g.waterSource = c.waterSource;
      g._waterF = num(c.factors?.water);
    }
  }
  return [...by.values()]
    .map(g => ({
      village: g.village,
      mandal: g.mandal,
      district: g.district,
      state: g.state,
      suitableAcres: g.suitableAcres,
      expectedT: g.expectedT,
      avgSuitability: g.croplandW > 0 ? g.suitW / g.croplandW : null,
      roadKm: g.roadKmW > 0 ? g.roadKmSum / g.roadKmW : null,
      waterSource: g.waterSource,
      nCells: g.nCells,
    }))
    .sort((a, b) => b.suitableAcres - a.suitableAcres || (a.roadKm ?? 99) - (b.roadKm ?? 99))
    .slice(0, limit);
}

export function villagesToCSV(rows) {
  const cols = ['village', 'mandal', 'district', 'state', 'road_km', 'suitable_acres', 'expected_t_yr', 'water_source', 'n_cells'];
  const esc = v => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [cols.join(',')];
  for (const r of rows) {
    lines.push([
      r.village, r.mandal, r.district, r.state,
      fin(r.roadKm) ? r.roadKm.toFixed(2) : '',
      fin(r.suitableAcres) ? r.suitableAcres.toFixed(1) : '',
      fin(r.expectedT) ? r.expectedT.toFixed(0) : '',
      r.waterSource, r.nCells,
    ].map(esc).join(','));
  }
  return lines.join('\n');
}

/** Competitors with lon/lat for cell-level overlap (from analysis + plants list). */
export function plantsForGrid(analysis, I = {}) {
  const list = competitorPlants(analysis, I.ownPlantId, COMPETITION_RADIUS_KM);
  return list.map(p => ({
    ...p,
    lon: p.lon ?? p.coordinates?.[0],
    lat: p.lat ?? p.coordinates?.[1],
  })).filter(p => fin(p.lon) && fin(p.lat));
}

/**
 * Full Napier-grid analysis for a pin. `cells` already loaded (or empty).
 * Returns need, rings, zone, villages, geojson, and score factor inputs.
 */
export function analyseNapierGrid(pt, raw = {}, cells = [], analysis = {}) {
  const need = feedstockNeed(raw);
  const I = normaliseInputs({ ...raw, napierLossPct: raw.napierLossPct ?? need.lossPct, signUpCapPct: raw.signUpCapPct ?? 15 });
  const plants = plantsForGrid(analysis, I);
  const enriched = enrichCells(cells, pt, I, plants, 150);
  const rings = ringStats(enriched, need);
  const zone = procurementZone(enriched, need);
  const villages = startHereVillages(zone);
  const headline = rings.find(r => r.radiusKm === 25) || rings.find(r => r.radiusKm === (I.radius || 25)) || rings[rings.length - 1];
  // Prompt C fix: score sign-up must be the 10 km ring only — never fall back to 25 km or zone cap.
  const ring10 = rings.find(r => r.radiusKm === 10) || null;
  const ring25 = rings.find(r => r.radiusKm === 25) || headline || null;
  const signUpShare25 = fin(ring25?.signUpShare) ? ring25.signUpShare : (fin(headline?.signUpShare) ? headline.signUpShare : null);
  const signUpShare10 = fin(ring10?.signUpShare) ? ring10.signUpShare : null;
  const signUpShare = signUpShare10;
  return {
    version: NAPIER_GRID_VERSION,
    need,
    rings,
    zone,
    villages,
    headline,
    ring10,
    cells: enriched,
    geojson: cellsToGeoJSON(enriched, { radiusRoadKm: Math.max(I.radius || 25, 25) }),
    zoneGeoJSON: zone.outline,
    scoreInputs: {
      signUpShare,
      signUpShare10,
      signUpShare25,
      signUpBand: signUpBand(signUpShare),
      signUpBand10: signUpBand(signUpShare10),
      signUpBand25: signUpBand(signUpShare25),
      averageHaulKm: zone.averageHaulKm ?? headline?.averageHaulKm,
      waterAssured: zone.waterAssured,
      competitionShare: zone.competitionShare,
      coverage: headline?.coverage,
      suitableAcres: headline?.suitableAcres ?? zone.suitableAcres,
      suitableAcres10: ring10?.suitableAcres,
      zoneSuitableAcres: zone.suitableAcres,
      acresNeeded: need.acresNeeded,
      tYr: need.tYr,
      meetsNeed: zone.meetsNeed,
      nZoneCells: zone.cells.length,
      gridLoaded: cells.length > 0,
    },
  };
}

// ─── Tile loading (browser / Node with fetch) ───────────────────────────────

let indexCache = null;
const tileCache = new Map();

export async function loadNapierIndex(base = '/data/napier') {
  if (indexCache) return indexCache;
  const res = await siteFetch(`${base}/index.json`, () => fetch(`${base}/index.json`));
  if (!res.ok) throw new Error(`Napier index ${res.status}`);
  indexCache = await res.json();
  return indexCache;
}

export async function loadNapierTile(parent, base = '/data/napier') {
  if (tileCache.has(parent)) return tileCache.get(parent);
  const res = await siteFetch(`${base}/${parent}.json`, () => fetch(`${base}/${parent}.json`));
  if (!res.ok) throw new Error(`Napier tile ${parent} ${res.status}`);
  const data = await res.json();
  tileCache.set(parent, data);
  return data;
}

/** Parents whose res-5 disk may intersect a radius around the pin. */
export function parentsNear(pt, radiusKm, index) {
  const [lon, lat] = pt;
  const origin = latLngToCell(lat, lon, 5);
  // res-5 edge ~8 km; disk k ≈ radius/edge + 1
  const k = Math.max(1, Math.ceil(radiusKm / 8) + 1);
  let disk;
  try { disk = new Set(gridDisk(origin, k)); } catch { disk = new Set([origin]); }
  let parents = (index?.parents || []).filter(p => disk.has(p.parent));
  if (parents.length) return parents;
  try {
    const big = new Set(gridDisk(origin, Math.ceil(radiusKm / 6) + 2));
    parents = (index?.parents || []).filter(p => big.has(p.parent));
  } catch { /* ignore */ }
  return parents;
}

/** Load all cells within road-radius (approx via straight × factor) of the pin. */
export async function loadCellsNear(pt, radiusKm = 30, base = '/data/napier') {
  const index = await loadNapierIndex(base);
  const straight = radiusKm / ROAD_FACTOR + 5;
  const parents = parentsNear(pt, straight, index);
  const tiles = await Promise.all(parents.map(p => loadNapierTile(p.parent, base).catch(() => null)));
  const cells = [];
  for (const t of tiles) {
    if (!t?.cells) continue;
    for (const c of t.cells) {
      if (cellRoadKm(pt, c) <= radiusKm + 1) cells.push(c);
    }
  }
  return { cells, parents: parents.map(p => p.parent), index };
}

/** Convenience: load + analyse. */
export async function napierGridForPin(pt, raw = {}, analysis = {}, opts = {}) {
  const radius = opts.radiusKm ?? Math.max(raw.radius || 25, 25) + 5;
  const { cells, parents } = await loadCellsNear(pt, radius, opts.base);
  const result = analyseNapierGrid(pt, raw, cells, analysis);
  result.parentsLoaded = parents;
  return result;
}

/** Reset caches (tests). */
export function resetNapierGridCache() {
  indexCache = null;
  tileCache.clear();
}
