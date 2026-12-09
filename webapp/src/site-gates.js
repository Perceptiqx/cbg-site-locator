/**
 * Model 8.5 checks (not scored): land-use at pin, road access, plus helpers for auto platform capex.
 */
import { LAND_USE_GATE, ROAD_ACCESS_GATE, FLOOD_MITIGATION } from './config/model-config.js';
import { coverAt } from './land-intelligence.js';
import { assessmentField } from './assessment-field.js';
import { overtureRoadAccess } from '../shared/overture-habitation.js';

const fin = v => Number.isFinite(v);

/** Land-use gate at the plant pin. Water/forest/wetland = fail; built-up = review. */
export function landUseGate(I, land = null, G = LAND_USE_GATE) {
  const pt = I.analysis?.pt || I.pt;
  const cls = fin(I.pinLandClass) ? I.pinLandClass
    : (pt && land ? coverAt(pt, land) : null);
  const label = G.labels?.[String(cls)] || (cls == null ? 'unknown' : `class ${cls}`);
  const field = I.evidence?.landUse;
  if (field === 'pass' || field === 'fail') {
    return { ok: field === 'pass', kind: 'landUse', status: field, classCode: cls, text: `Land use at pin: field check ${field} (${label}).` };
  }
  if (cls == null) {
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
  if ((G.reviewClasses || []).includes(cls)) {
    return {
      ok: null, kind: 'landUse', status: 'review', classCode: cls,
      field: assessmentField({ value: cls, unit: 'land-cover class', source: `Pin sample ${label}`, step: land?.source ? 'live' : 'estimate', url: land?.source_url || '' }),
      text: `Land use at pin is built-up (${label}): review title, setback and conversion before committing.`,
    };
  }
  return {
    ok: true, kind: 'landUse', status: 'pass', classCode: cls,
    field: assessmentField({ value: cls, unit: 'land-cover class', source: `Pin sample ${label}`, step: land?.source ? 'live' : 'estimate', url: land?.source_url || '' }),
    text: `Land use at pin passes screening (${label}).`,
  };
}

/** Nearest all-weather OSM / Overture highway distance (km). */
export function nearestAllWeatherKm(osm, classes = ROAD_ACCESS_GATE.classes) {
  const roads = osm?.roads || osm?.highways || [];
  const allowed = new Set(classes || []);
  const hits = roads.filter(r => fin(r.d) && (!allowed.size || allowed.has(r.class) || allowed.has(r.highway)));
  if (hits.length) return Math.min(...hits.map(r => r.d));
  // Model 8.6: Overture class+surface fallback
  const ov = overtureRoadAccess(osm?.overture_roads || osm?.overtureRoads || [], classes);
  return fin(ov.km) ? ov.km : null;
}

/** Road-access gate: no all-weather within maxKm → review; approach cost feeds Site works. */
export function roadAccessGate(I, osm = null, G = ROAD_ACCESS_GATE) {
  const maxKm = G.allWeatherMaxKm ?? 2;
  const ov = overtureRoadAccess(osm?.overture_roads || osm?.overtureRoads || [], G.classes);
  const km = fin(I.roadAccessKm) ? I.roadAccessKm : (fin(ov.km) ? ov.km : nearestAllWeatherKm(osm, G.classes));
  const source = fin(ov.km) && !(fin(I.roadAccessKm)) && !(osm?.roads || []).some(r => fin(r.d))
    ? `Overture ${ov.class || 'road'} (${ov.surface || 'surface'})`
    : 'Nearest OSM/Overture motorway–tertiary';
  const step = fin(ov.km) ? (ov.step || 'snapshot') : (fin(km) ? 'snapshot' : 'missing');
  const field = I.evidence?.roadAccess;
  if (field === 'pass' || field === 'fail') {
    return { ok: field === 'pass', kind: 'roadAccess', status: field, km, text: `Road access: field check ${field}${fin(km) ? ` (${km.toFixed(1)} km)` : ''}.` };
  }
  if (!fin(km)) {
    return {
      ok: null, kind: 'roadAccess', status: 'pending', km: null, step: 'missing',
      text: 'Road access pending (no OSM/Overture highway extract yet).',
    };
  }
  if (km > maxKm) {
    return {
      ok: null, kind: 'roadAccess', status: 'review', km, step,
      approachKm: km,
      field: assessmentField({ value: km, unit: 'km', source, step }),
      text: `No all-weather road within ${maxKm} km (nearest ${km.toFixed(1)} km): review access; approach spur cost enters Site works.`,
    };
  }
  return {
    ok: true, kind: 'roadAccess', status: 'pass', km, step,
    field: assessmentField({ value: km, unit: 'km', source, step }),
    text: `All-weather road within ${maxKm} km (nearest ${km.toFixed(1)} km).`,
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
