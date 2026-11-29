// Cascade delivery to many outlets. One CNG outlet cannot absorb a whole plant's output, so output is
// allocated to the nearest operational outlets up to a planning absorption per outlet. Trip cost and
// truck hours are linear in distance, so the quantity-weighted mean one-way road distance reproduces the
// per-outlet total exactly in the existing delivery formula.

import { COMPRESSION_PAY, TRANSPORT_PAY_BANDS, TRANSPORT_PAY_ROUTES } from './config/model-config.js';

// Usable gas per water-litre: methane 183 kg/m³ at 250 bar / 30 °C minus 13 kg/m³ left at ~20 bar
// residual (CoolProp, pure methane) ≈ 0.17; 0.16 allows for warm fills settling below 250 bar.
export const USABLE_KG_PER_WATER_LITRE = { base: 0.16, low: 0.14, high: 0.17 };
export const CASCADE_WATER_LITRES = { base: 3000, low: 3000, high: 4500 };
// BGL (AP/TG) averaged 1,430 kg/day CNG per station in FY25 (annual report); CBG can displace only part of it.
// One decant point handles about 2,700 kg/day, which bounds a mother/booster station.
export const OUTLET_ABSORPTION_KG_DAY = { cng: { base: 1000, low: 500, high: 1500 }, mother: { base: 2000, low: 1000, high: 2700 } };
export const CASCADE_LIMITS = { maxOneWayKm: 100, outletsConsidered: 80 };
export const DETOUR = { base: 1.35, min: 1.1, max: 2 };

/** Road/straight-line ratio, calibrated from a routed distance to the nearest outlet when available. */
export function detourFactor(routedKm, straightKm) {
  if (Number.isFinite(routedKm) && Number.isFinite(straightKm) && straightKm > 0.5) return Math.min(DETOUR.max, Math.max(DETOUR.min, routedKm / straightKm));
  return DETOUR.base;
}

/**
 * outlets: [{ d: straight km, type: 'cng' | 'mother', name, operator }]
 * Returns the allocation, weighted distance and shortfall. Unabsorbed volume is costed at the farthest
 * considered distance (or the limit) and flagged; it is never treated as sold nearby.
 */
export function cascadeAllocation(outlets, dayKg, { detour = DETOUR.base, absorption = 'base', maxKm = CASCADE_LIMITS.maxOneWayKm } = {}) {
  const ranked = (outlets || []).filter(o => Number.isFinite(o?.d)).map(o => ({ ...o, roadKm: o.d * detour })).sort((a, b) => a.roadKm - b.roadKm).slice(0, CASCADE_LIMITS.outletsConsidered);
  const rows = []; let left = Math.max(0, dayKg || 0);
  for (const o of ranked) {
    if (left <= 0 || o.roadKm > maxKm) break;
    const cap = (OUTLET_ABSORPTION_KG_DAY[o.type] || OUTLET_ABSORPTION_KG_DAY.cng)[absorption];
    const kg = Math.min(cap, left); left -= kg;
    rows.push({ name: o.name, operator: o.operator, type: o.type, straightKm: o.d, roadKm: o.roadKm, kgDay: kg, capacityKgDay: cap });
  }
  const allocated = rows.reduce((s, r) => s + r.kgDay, 0);
  const shortfallKm = rows.length ? Math.max(rows.at(-1).roadKm, Math.min(maxKm, rows.at(-1).roadKm * 1.5)) : maxKm;
  const weightedKm = dayKg > 0 ? (rows.reduce((s, r) => s + r.kgDay * r.roadKm, 0) + left * shortfallKm) / dayKg : null;
  return {
    rows, outletsUsed: rows.length, allocatedKgDay: allocated, shortfallKgDay: left, shortfallPct: dayKg > 0 ? left / dayKg * 100 : 0,
    weightedKm, nearestKm: rows[0]?.roadKm ?? null, farthestKm: rows.at(-1)?.roadKm ?? null, detour, maxKm,
  };
}

/** Fleet sizing for one average trip profile. Hours are working hours per vehicle-day (two-shift drivers). */
export function cascadeFleet({ dayKg, payloadKg, oneWayKm, speedKmh = 30, handlingHours = 2, workingHours = 20, spare = 0.1 }) {
  if (!(dayKg > 0 && payloadKg > 0 && oneWayKm > 0)) return null;
  const trips = dayKg / payloadKg, cycleHours = 2 * oneWayKm / speedKmh + handlingHours;
  const vehicles = Math.max(1, Math.ceil(trips * cycleHours / workingHours * (1 + spare)));
  return { trips, cycleHours, vehicles, vehicleKmDay: trips * 2 * oneWayKm, cascadeUnits: vehicles * 2 };
}

export const DELIVERY_PAY = { compression: COMPRESSION_PAY, transportBands: TRANSPORT_PAY_BANDS, transportRoutes: TRANSPORT_PAY_ROUTES };

/** Transport payment band for a one-way road distance, ₹/kg. */
export function transportPay(oneWayRoadKm, bands = TRANSPORT_PAY_BANDS) {
  const km = Number.isFinite(oneWayRoadKm) ? Math.max(0, oneWayRoadKm) : 0;
  return (bands.find(b => b.maxKm == null || km <= b.maxKm) || bands.at(-1)).inrPerKg;
}

/** Compression plus (cascade only) transport payment for a route, ₹/kg. Unverified under ACP. */
export function deliveryCredit(route, oneWayRoadKm, cfg = DELIVERY_PAY) {
  const compression = cfg.compression[route] ?? 0;
  return compression + (cfg.transportRoutes.includes(route) ? transportPay(oneWayRoadKm, cfg.transportBands) : 0);
}

// Pipeline connection planning values by target. Trunk tap-offs need high-pressure hot-tap / valve works
// and longer approvals than a CGD steel-network tie-in. Unit costs are planning allowances, not quotes.
export const PIPELINE = {
  // Pipelines follow the shortest justifiable route (DPI asks for justification otherwise).
  routeFactor: { base: 1.15, low: 1.1, high: 1.3 },
  // Steel spur ₹1 cr/km is the GOBARdhan DPI costing norm; skid covers metering, GC, H₂S/moisture analysers, PRS and odorant.
  cgd: { rateLakhKm: [100, 60, 200], skidLakh: [150, 60, 300], leadMonths: [9, 6, 18], label: 'nearest city gate (network lead only)' },
  // Trunk adds a hot tap (≈ ₹12 lakh service, GeM 2024) and higher-pressure valve works.
  trunk: { rateLakhKm: [100, 60, 200], skidLakh: [175, 75, 350], leadMonths: [18, 12, 30], label: 'nearest listed trunk tap-off' },
};
/** Planning pipeline option for one target from the straight-line distance to its lead. */
export function pipelineOption(target, straightKm) {
  const P = PIPELINE[target === 'cgd' ? 'cgd' : 'trunk'], d = Number.isFinite(straightKm) ? straightKm : 25, R = PIPELINE.routeFactor;
  const km = Math.max(0.1, d * R.base), rate = P.rateLakhKm[0], skid = P.skidLakh[0];
  return { target: target === 'cgd' ? 'cgd' : 'trunk', straightKm: Number.isFinite(straightKm) ? straightKm : null, km, kmLow: Math.max(0.1, d * R.low), kmHigh: d * R.high,
    rateLakhKm: rate, rateLow: P.rateLakhKm[1], rateHigh: P.rateLakhKm[2], skidLakh: skid, skidLow: P.skidLakh[1], skidHigh: P.skidLakh[2],
    leadMonths: P.leadMonths[0], leadLow: P.leadMonths[1], leadHigh: P.leadMonths[2], annualLakh: (km * rate + skid) * 0.02, label: P.label };
}
