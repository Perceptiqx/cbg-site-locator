/**
 * Model 9.0 substation catalog: nearest ≥33 kV by road allowance.
 */
import { km } from './lib/geo.js';
import { CONNECTION_COSTS } from './config/utility-rules.js';

let _catalog = null;

export async function loadSubstations(fetchImpl = fetch) {
  if (_catalog) return _catalog;
  const j = await fetchImpl('data/substations_ap_tg.geojson').then(r => r.json());
  _catalog = j;
  return j;
}

export function setSubstationsCatalog(fc) { _catalog = fc; }

/** Scripts/tests only — simulate browser boot where catalog GeoJSON is never loaded. */
export function resetSubstationsCatalogForTests() { _catalog = null; }

export function catalogFeatures(catalog = _catalog) {
  return catalog?.features || [];
}

/** Eligible connection points: voltage tagged ≥33 kV (33/11 and higher). */
export function eligible33kv(features = catalogFeatures()) {
  return features.filter(f => {
    const p = f.properties || {};
    const kv = p.voltage_kv ?? (Array.isArray(p.voltages_kv) ? Math.max(0, ...p.voltages_kv) : null);
    return Number.isFinite(kv) && kv >= 33;
  });
}

export function unknownVoltageOnly(features = catalogFeatures()) {
  const near = features.filter(f => f.properties?.voltage_kv == null || f.properties?.voltage_label === 'unknown voltage');
  return near;
}

/**
 * Nearest ≥33 kV substation. Road km = straight × routeFactor (unsurveyed).
 * Returns null when nothing within maxKm with known ≥33 kV.
 */
export function nearest33kvSubstation(pt, {
  catalog = _catalog,
  maxKm = 15,
  routeFactor = CONNECTION_COSTS.routeFactor ?? 1.35,
} = {}) {
  if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) return null;
  let best = null;
  for (const f of eligible33kv(catalogFeatures(catalog))) {
    const c = f.geometry?.coordinates;
    if (!c) continue;
    const straight = km(pt, c);
    if (straight > maxKm * 1.5 && straight > maxKm) continue; // coarse reject
    const road = straight * routeFactor;
    if (road > maxKm) continue;
    if (!best || road < best.roadKm) {
      const p = f.properties;
      best = {
        id: p.id, name: p.name, at: c, straightKm: +straight.toFixed(2), roadKm: +road.toFixed(2),
        voltageKv: p.voltage_kv, voltages_kv: p.voltages_kv || [],
        source: p.source, match_confidence: p.match_confidence,
        voltage_inferred: !!p.voltage_inferred, operator: p.operator,
        kind: 'substation',
      };
    }
  }
  return best;
}

/** Connection cost planning: road km × ₹/km (33 kV) + bay charges. Both inputs unverified until DISCOM quote. */
export function connectionCost33kv(roadKm, {
  lineLakhKm = CONNECTION_COSTS[33]?.overheadLakhKm?.[0] ?? 18,
  bayLakh = CONNECTION_COSTS[33]?.substationBayLakh?.[0] ?? 40,
  status = 'unverified',
} = {}) {
  const lineLakh = (Number.isFinite(roadKm) ? roadKm : 0) * lineLakhKm;
  return {
    roadKm: roadKm ?? null,
    lineLakhKm,
    lineLakh: +lineLakh.toFixed(2),
    bayLakh,
    totalLakh: +(lineLakh + bayLakh).toFixed(2),
    status,
    note: '33 kV line ₹/km and bay charges are planning inputs (unverified until DISCOM estimate).',
  };
}
