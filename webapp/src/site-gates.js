/**
 * Model 8.5 checks (not scored): land-use at pin, road access, plus helpers for auto platform capex.
 */
import { LAND_USE_GATE, ROAD_ACCESS_GATE, FLOOD_MITIGATION } from './config/model-config.js';
import { coverAt } from './land-intelligence.js';
import { assessmentField } from './assessment-field.js';

const fin = v => Number.isFinite(v);

/** Land-use gate at the plant pin. Water/forest/wetland = fail; built-up / habitation <0.5 km = review.
 * Model 8.8: cropland (or other pass class) with habitation >0.5 km passes — a distant OSM
 * residential polygon alone does not force review. */
export function landUseGate(I, land = null, G = LAND_USE_GATE, habitation = null) {
  const pt = I.analysis?.pt || I.pt;
  const cls = fin(I.pinLandClass) ? I.pinLandClass
    : (pt && land ? coverAt(pt, land) : null);
  const label = G.labels?.[String(cls)] || (cls == null ? 'unknown' : `class ${cls}`);
  const field = I.evidence?.landUse;
  const habKm = fin(habitation?.km) ? habitation.km : (fin(I.habitationKm) ? I.habitationKm : null);
  const habBasis = habitation?.basis || I.habitationBasis || null;
  const nearHabitation = fin(habKm) && habKm < 0.5;
  const builtUp = cls === 50;
  const dwellingProofKm = 0.3;
  const dwellingBases = new Set(['building', 'residential', 'open_buildings', 'habitation_grid', 'building_cluster']);
  const dwellingClear = fin(habKm) && habKm >= dwellingProofKm && dwellingBases.has(habBasis);
  // Built-up at pin fails unless building data proves ≥300 m clear to a dwelling footprint.
  if (builtUp && !dwellingClear && field !== 'pass') {
    if (habKm == null || !dwellingBases.has(habBasis)) {
      return {
        ok: null, kind: 'landUse', status: 'pending', classCode: cls,
        text: 'Built-up land at pin: setback pending until Open Buildings or OSM footprints load.',
      };
    }
    if (habKm < dwellingProofKm) {
      return {
        ok: false, kind: 'landUse', status: 'fail', classCode: cls, habitationKm: habKm,
        text: `Built-up land at pin with dwelling ${habKm.toFixed(2)} km away — below 300 m clearance.`,
      };
    }
  }
  // Distant residential polygon edge (>0.5 km) does not override cropland pass.
  const residentialNear = builtUp || (habBasis === 'residential' && nearHabitation);
  if (field === 'pass' || field === 'fail') {
    if (field === 'pass' && (nearHabitation || residentialNear)) {
      return { ok: null, kind: 'landUse', status: 'review', classCode: cls, habitationKm: habKm,
        text: nearHabitation
          ? `Habitation ${habKm.toFixed(2)} km (<0.5 km): land use review.`
          : `Built-up land use at pin: review.` };
    }
    return { ok: field === 'pass', kind: 'landUse', status: field, classCode: cls, text: `Land use at pin: field check ${field} (${label}).` };
  }
  if (cls == null && !nearHabitation && !residentialNear) {
    return {
      ok: null, kind: 'landUse', status: 'pending', classCode: null,
      text: 'Land use at pin pending (no land-cover sample yet).',
    };
  }
  if ((G.failClasses || []).includes(cls)) {
    return {
      ok: false, kind: 'landUse', status: 'fail', classCode: cls,
      field: assessmentField({ value: cls, unit: 'land-cover class', source: `Pin sample ${label}`, step: land?.source ? 'live' : 'estimate', url: land?.source_url || '' }),
      text: `Land use at pin fails: ${label}. Relocate the plant footprint off water / forest / wetland.`,
    };
  }
  if ((G.reviewClasses || []).includes(cls) || nearHabitation || residentialNear) {
    const reason = nearHabitation ? `habitation ${habKm.toFixed(2)} km (<0.5 km)`
      : builtUp ? `built-up (${label})`
        : 'homes mapped within 0.5 km';
    return {
      ok: null, kind: 'landUse', status: 'review', classCode: cls, habitationKm: habKm,
      field: assessmentField({ value: cls, unit: 'land-cover class', source: `Pin sample ${label}`, step: land?.source ? 'live' : 'estimate', url: land?.source_url || '' }),
      text: `Land use at pin is ${reason}: review title, setback and conversion before committing.`,
    };
  }
  return {
    ok: true, kind: 'landUse', status: 'pass', classCode: cls,
    field: assessmentField({ value: cls, unit: 'land-cover class', source: `Pin sample ${label}`, step: land?.source ? 'live' : 'estimate', url: land?.source_url || '' }),
    text: `Land use at pin passes screening (${label}).`,
  };
}

const PAVED = new Set((ROAD_ACCESS_GATE.pavedSurfaces || ['paved', 'asphalt', 'concrete', 'cement', 'chipseal', 'paving_stones']).map(s => String(s).toLowerCase()));
const DISTRICT = new Set(ROAD_ACCESS_GATE.pavedDistrictClasses || ['unclassified', 'residential', 'road']);

/** True when an OSM road row counts as Model 9.0 truck access (trunk–tertiary or paved district road). */
export function isAllWeatherRoad(r, G = ROAD_ACCESS_GATE) {
  if (!r) return false;
  const hw = r.class || r.highway || r.kind;
  const allowed = new Set(G.classes || []);
  if (allowed.has(hw)) return true;
  if (DISTRICT.has(hw)) {
    const surface = String(r.surface || r.paved || '').toLowerCase();
    if (r.paved === true || PAVED.has(surface)) return true;
  }
  return false;
}

/** Nearest all-weather OSM highway / paved district road distance (km). */
export function nearestAllWeatherKm(osm, classes = ROAD_ACCESS_GATE.classes) {
  const raw = osm?.roads || osm?.highways || [];
  // Live /api/osm returns [{ label, nearest: { d, class, ... } }]; fixtures flatten to { d, class }.
  const roads = raw.flatMap(r => (r?.nearest ? [r.nearest] : [r]));
  const G = { ...ROAD_ACCESS_GATE, classes: classes || ROAD_ACCESS_GATE.classes };
  const hits = roads.filter(r => fin(r.d) && isAllWeatherRoad(r, G));
  if (hits.length) return Math.min(...hits.map(r => r.d));
  return null;
}

/** Road-access gate: pending only if the roads tile is genuinely missing. */
export function roadAccessGate(I, osm = null, G = ROAD_ACCESS_GATE) {
  const maxKm = G.allWeatherMaxKm ?? 2;
  const km = fin(I.roadAccessKm) ? I.roadAccessKm : nearestAllWeatherKm(osm, G.classes);
  const source = 'Nearest OSM trunk–tertiary or paved district road (snapshot tiles)';
  const tileMissing = osm?.parts?.roads?.ok === false || osm?.roadsTileMissing === true
    || I.roadsTileMissing === true || (osm?.err && /road/i.test(String(osm.err)));
  const tilePresent = Array.isArray(osm?.roads) || osm?.parts?.roads?.ok === true || I.roadsTilePresent === true;
  const step = fin(km) ? 'snapshot' : (tileMissing ? 'missing' : (tilePresent ? 'snapshot' : 'missing'));
  const field = I.evidence?.roadAccess;
  if (field === 'pass' || field === 'fail') {
    return { ok: field === 'pass', kind: 'roadAccess', status: field, km, text: `Road access: field check ${field}${fin(km) ? ` (${km.toFixed(1)} km)` : ''}.` };
  }
  if (!fin(km)) {
    if (tileMissing || !tilePresent) {
      return {
        ok: null, kind: 'roadAccess', status: 'pending', km: null, step: 'missing',
        text: 'Road access pending (roads tile genuinely missing).',
      };
    }
    return {
      ok: null, kind: 'roadAccess', status: 'review', km: null, step: 'snapshot',
      text: 'Roads tile present but no trunk/primary/secondary/tertiary or paved district road within search: review access.',
    };
  }
  if (km > maxKm) {
    return {
      ok: null, kind: 'roadAccess', status: 'review', km, step,
      approachKm: km,
      field: assessmentField({ value: km, unit: 'km', source, step }),
      text: `No truck-grade road within ${maxKm} km (nearest ${km.toFixed(1)} km): review access; approach spur cost enters Site works.`,
    };
  }
  return {
    ok: true, kind: 'roadAccess', status: 'pass', km, step,
    field: assessmentField({ value: km, unit: 'km', source, step }),
    text: `Trunk/primary/secondary/tertiary or paved district road within ${maxKm} km (nearest ${km.toFixed(1)} km).`,
  };
}

/**
 * Auto platform capex when flood is review/fail, unless the user marks HFL safe.
 * Returns { floodMitigation, floodMitigationCapexCr, auto }.
 */
export function autoFloodPlatform(I, floodGateResult) {
  const hflSafe = I.hflSafe === true || I.evidence?.flood === 'pass';
  if (hflSafe) {
    return { floodMitigation: false, floodMitigationCapexCr: 0, auto: false, reason: 'HFL marked safe / field pass — platform removed' };
  }
  const needs = floodGateResult && (floodGateResult.status === 'review' || floodGateResult.status === 'fail' || floodGateResult.ok === false);
  if (!needs && I.floodMitigation !== true) {
    return { floodMitigation: false, floodMitigationCapexCr: 0, auto: false, reason: 'Flood gate clear' };
  }
  if (!needs && I.floodMitigation === true) {
    // User explicitly toggled mitigation on a clear site — keep their choice.
    const M = FLOOD_MITIGATION;
    const cr = I.floodMitigationCapexCr > 0 ? I.floodMitigationCapexCr
      : (M.platformRaiseM * M.plantFootprintAcres * M.fillLakhPerAcreMetre) / 100;
    return { floodMitigation: true, floodMitigationCapexCr: cr, auto: false, reason: 'User-selected platform' };
  }
  const M = FLOOD_MITIGATION;
  const cr = (M.platformRaiseM * M.plantFootprintAcres * M.fillLakhPerAcreMetre) / 100;
  return { floodMitigation: true, floodMitigationCapexCr: cr, auto: true, reason: 'Auto platform on flood review/fail' };
}
