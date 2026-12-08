// Cascade delivery to many outlets. One CNG outlet cannot absorb a whole plant's output, so output is
// allocated to the nearest operational outlets up to a planning absorption per outlet. Trip cost and
// truck hours are linear in distance, so the quantity-weighted mean one-way road distance reproduces the
// per-outlet total exactly in the existing delivery formula.

import { COMPRESSION_PAY, TRANSPORT_PAY_BANDS, TRANSPORT_PAY_ROUTES, HANDBOOK_POLICY_2026, OFFTAKE_COSTING_81, CASCADE_COMPETITION, GAIL_SYNCHRO_CGD } from './config/model-config.js';
import { km } from './lib/geo.js';

/** Match a CGD operator name to the GAIL synchro list. Unknown → unverified. */
export function synchroEligibility(outlet, plantGa = null, plantState = null, list = GAIL_SYNCHRO_CGD) {
  const op = String(outlet?.operator || '').trim();
  if (!op) return { eligibility: 'unverified', entity: null, crossState: false };
  const entities = list?.entities || [];
  const hit = entities.find(e => (e.names || []).some(n => op.toLowerCase().includes(String(n).toLowerCase())));
  if (!hit) return { eligibility: 'unverified', entity: null, crossState: false };
  const outState = outlet.state || outlet.ga_state || null;
  const crossState = !!(plantState && outState && String(plantState).slice(0, 2).toLowerCase() !== String(outState).slice(0, 2).toLowerCase()
    && !hit.states?.some(s => String(s).toLowerCase() === String(plantState).toLowerCase() || String(s).toLowerCase() === String(outState).toLowerCase()));
  // Synchro entity known for supply from this plant's GA when gaCodes empty or includes plantGa.
  const gaOk = !plantGa || !(hit.gaCodes || []).length || hit.gaCodes.includes(String(plantGa));
  return { eligibility: gaOk ? 'synchro' : 'ineligible', entity: hit.id, crossState };
}

/** Share of cascade volume by operator; flags concentration above the library threshold. */
export function buyerConcentration(rows, thresholdPct = GAIL_SYNCHRO_CGD?.buyerConcentrationPct ?? 80) {
  const by = new Map(), total = (rows || []).reduce((s, r) => s + (r.kgDay || 0), 0);
  for (const r of rows || []) {
    const k = r.operator || r.entity || 'unknown';
    by.set(k, (by.get(k) || 0) + (r.kgDay || 0));
  }
  const ranked = [...by.entries()].map(([operator, kgDay]) => ({ operator, kgDay, share: total > 0 ? kgDay / total : 0 })).sort((a, b) => b.share - a.share);
  const top = ranked[0];
  const note = top && top.share * 100 > thresholdPct
    ? `Buyer concentration: ${top.operator} takes ${Math.round(top.share * 100)}% of cascade volume (threshold ${thresholdPct}%).`
    : null;
  return { ranked, top, note, thresholdPct };
}

// Usable gas per water-litre: methane 183 kg/m³ at 250 bar / 30 °C minus 13 kg/m³ left at ~20 bar
// residual (CoolProp, pure methane) ≈ 0.17; 0.16 allows for warm fills settling below 250 bar.
export const USABLE_KG_PER_WATER_LITRE = { base: 0.16, low: 0.14, high: 0.17 };
export const CASCADE_WATER_LITRES = { base: 3000, low: 3000, high: 4500 };
// BGL (AP/TG) averaged 1,430 kg/day CNG per station in FY25 (annual report); CBG can displace only part of it.
// One decant point handles about 2,700 kg/day, which bounds a mother/booster station.
export const OUTLET_ABSORPTION_KG_DAY = { cng: { base: 1000, low: 500, high: 1500 }, mother: { base: 2000, low: 1000, high: 2700 } };
export const CASCADE_LIMITS = { maxOneWayKm: 100, outletsConsidered: 80 };
export const DETOUR = { base: OFFTAKE_COSTING_81?.detourBase ?? 1.35, min: 1.1, max: 2, shrinkKm: OFFTAKE_COSTING_81?.detourShrinkKm ?? 25 };
export { CASCADE_COMPETITION };

const plantCoords = p => (Array.isArray(p?.coords) ? p.coords : Number.isFinite(p?.lon) && Number.isFinite(p?.lat) ? [p.lon, p.lat] : null);
const outletCoords = o => (Number.isFinite(o?.lon) && Number.isFinite(o?.lat) ? [o.lon, o.lat] : Array.isArray(o?.coords) ? o.coords : null);
const statusOk = (status, includeUC) => {
  const s = String(status || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (/operat|commission/.test(s)) return true;
  if (includeUC && /under_construction|construction|wip/.test(s)) return true;
  return false;
};

/** Free absorption at one outlet after sharing with competing plants that also reach it. */
export function outletFreeCapacity(outlet, cap, { plants = [], pin = null, detour = DETOUR.base, maxKm = CASCADE_LIMITS.maxOneWayKm, utilisation = 1, cfg = CASCADE_COMPETITION, ourId = 'ours' } = {}) {
  const ourPt = pin || outletCoords(outlet);
  const outPt = outletCoords(outlet);
  const ourRoad = Number.isFinite(outlet.roadKm) ? outlet.roadKm : Number.isFinite(outlet.d) ? outlet.d * detour : null;
  const elig = synchroEligibility(outlet, cfg.plantGa, cfg.plantState);
  if (!(ourRoad > 0) || ourRoad > maxKm) return { freeKgDay: 0, competitors: [], eligibility: elig.eligibility, entity: elig.entity, crossState: elig.crossState };
  if (!plants.length || !outPt || !ourPt) return { freeKgDay: cap, competitors: [], eligibility: elig.eligibility, entity: elig.entity, crossState: elig.crossState };
  const includeUC = cfg.includeUnderConstruction !== false;
  const reach = cfg.competitorRadiusKm ?? 75;
  const rivals = [];
  for (const p of plants) {
    if (!statusOk(p.status, includeUC)) continue;
    if (p.id && p.id === ourId) continue;
    const pc = plantCoords(p);
    if (!pc) continue;
    const straight = km(pc, outPt);
    if (straight > reach) continue;
    const roadKm = straight * detour;
    if (roadKm > maxKm) continue;
    const demand = Math.max(0, (+p.tpd || 0) * 1000 * utilisation);
    rivals.push({ id: p.id, name: p.name, tpd: +p.tpd || 0, status: p.status, roadKm, demand });
  }
  let free = cap;
  const split = cfg.split === 'nearest' ? 'nearest' : 'inverseDistance';
  if (rivals.length && split === 'nearest') {
    const claimants = [{ id: ourId, roadKm: ourRoad, demand: Infinity }, ...rivals].sort((a, b) => a.roadKm - b.roadKm || (a.id === ourId ? -1 : 1));
    let left = cap;
    free = 0;
    for (const c of claimants) {
      if (left <= 0) break;
      const take = Math.min(left, c.demand);
      if (c.id === ourId) free = take;
      left -= take;
    }
  } else if (rivals.length) {
    const weights = [{ id: ourId, w: 1 / ourRoad }, ...rivals.map(r => ({ id: r.id, w: 1 / r.roadKm }))];
    const sum = weights.reduce((s, x) => s + x.w, 0);
    free = sum > 0 ? cap * (1 / ourRoad) / sum : cap;
  }
  return { freeKgDay: Math.max(0, free), competitors: rivals, eligibility: elig.eligibility, entity: elig.entity, crossState: elig.crossState, split };
}

/** Road/straight-line ratio, calibrated from a routed distance to the nearest outlet when available.
 * Model 8.1 (`shrink: true`): a short routed trip only partly moves the 1.35 prior, so a 10 km calibration
 * cannot set the factor for 40–45 km outlets. */
export function detourFactor(routedKm, straightKm, { shrink = false } = {}) {
  if (!(Number.isFinite(routedKm) && Number.isFinite(straightKm) && straightKm > 0.5)) return DETOUR.base;
  const raw = Math.min(DETOUR.max, Math.max(DETOUR.min, routedKm / straightKm));
  if (!shrink) return raw;
  const w = Math.max(0, Math.min(1, straightKm / DETOUR.shrinkKm));
  return DETOUR.base + w * (raw - DETOUR.base);
}

/**
 * outlets: [{ d: straight km, type: 'cng' | 'mother', name, operator, lon?, lat?, absorptionKgDay? }]
 * Optional competition: { plants, pin, utilisation, cfg } shares each outlet's absorption with nearby GOBARdhan plants.
 * Returns the allocation, weighted distance and shortfall. Unabsorbed volume is costed at the farthest
 * considered distance (or the limit) and flagged; it is never treated as sold nearby.
 */
export function cascadeAllocation(outlets, dayKg, { detour = DETOUR.base, absorption = 'base', maxKm = CASCADE_LIMITS.maxOneWayKm, shortfallMode = 'farthest', competition = null, ownPlantId = '', plantGa = null, plantState = null, excludeIneligible = GAIL_SYNCHRO_CGD?.excludeIneligible === true } = {}) {
  const ranked = (outlets || []).filter(o => Number.isFinite(o?.d)).map(o => ({ ...o, roadKm: o.d * detour })).sort((a, b) => a.roadKm - b.roadKm).slice(0, CASCADE_LIMITS.outletsConsidered);
  const plants = competition?.plants || [];
  const pin = competition?.pin || null;
  const util = Number.isFinite(competition?.utilisation) ? competition.utilisation : 1;
  const cfg = { ...(competition?.cfg || CASCADE_COMPETITION), plantGa: plantGa ?? competition?.plantGa, plantState: plantState ?? competition?.plantState };
  const rows = []; let left = Math.max(0, dayKg || 0);
  let freeCapacityKgDay = 0, competitorsConsidered = 0, weightedKmNoCompetition = null, crossStateOutlets = 0, ineligibleSkipped = 0;
  const seen = new Set();
  // Baseline without competition (same absorption rules) for the with/without comparison.
  if (plants.length) {
    const base = cascadeAllocation(outlets, dayKg, { detour, absorption, maxKm, shortfallMode, competition: null, plantGa, plantState, excludeIneligible });
    weightedKmNoCompetition = base.weightedKm;
  }
  for (const o of ranked) {
    if (o.roadKm > maxKm) continue;
    const fullCap = Number.isFinite(o.absorptionKgDay) ? o.absorptionKgDay : (OUTLET_ABSORPTION_KG_DAY[o.type] || OUTLET_ABSORPTION_KG_DAY.cng)[absorption];
    const shared = plants.length
      ? outletFreeCapacity(o, fullCap, { plants, pin, detour, maxKm, utilisation: util, cfg, ourId: ownPlantId || 'ours' })
      : { ...synchroEligibility(o, cfg.plantGa, cfg.plantState), freeKgDay: fullCap, competitors: [] };
    if (excludeIneligible && shared.eligibility === 'ineligible') { ineligibleSkipped += 1; continue; }
    freeCapacityKgDay += shared.freeKgDay;
    for (const c of shared.competitors || []) { if (!seen.has(c.id)) { seen.add(c.id); competitorsConsidered += 1; } }
    if (left <= 0) continue;
    const kg = Math.min(shared.freeKgDay, left); if (kg <= 0) continue; left -= kg;
    if (shared.crossState) crossStateOutlets += 1;
    rows.push({
      name: o.name, operator: o.operator, type: o.type, straightKm: o.d, roadKm: o.roadKm, kgDay: kg,
      capacityKgDay: fullCap, freeKgDay: shared.freeKgDay, eligibility: shared.eligibility, entity: shared.entity, crossState: !!shared.crossState,
      competitors: shared.competitors?.length || 0, ga: o.ga || o.ga_code || null, state: o.state || null,
    });
  }
  const allocated = rows.reduce((s, r) => s + r.kgDay, 0);
  // 'farthest' (7.3k, unchanged): unabsorbed gas costed at ~1.5x the farthest outlet used. 'limit' (8.1): costed at the search limit,
  // because outlets beyond it were not found and the gas cannot be assumed to sit next to a small cluster.
  const shortfallKm = shortfallMode === 'limit' ? maxKm : rows.length ? Math.max(rows.at(-1).roadKm, Math.min(maxKm, rows.at(-1).roadKm * 1.5)) : maxKm;
  const weightedKm = dayKg > 0 ? (rows.reduce((s, r) => s + r.kgDay * r.roadKm, 0) + left * shortfallKm) / dayKg : null;
  // Transport payment per delivery point: each outlet's volume earns the slab for its own one-way road distance
  // (0 to 50 km, 1.50 above 50 up to 75, 2.50 above), so stations beyond 50 km are paid even when the weighted mean is under 50 km.
  const bandIndex = road => { const i = TRANSPORT_PAY_BANDS.findIndex(b => b.maxKm == null || road <= b.maxKm); return i < 0 ? TRANSPORT_PAY_BANDS.length - 1 : i; };
  const bands = TRANSPORT_PAY_BANDS.map((b, i) => ({ fromKm: i ? TRANSPORT_PAY_BANDS[i - 1].maxKm : 0, toKm: b.maxKm, inrPerKg: b.inrPerKg, kgDay: 0, outlets: 0 }));
  for (const r of rows) { const b = bands[bandIndex(r.roadKm)]; b.kgDay += r.kgDay; b.outlets += 1; r.payKg = b.inrPerKg; }
  if (left > 0) bands[bandIndex(shortfallKm)].kgDay += left;
  for (const b of bands) b.share = dayKg > 0 ? b.kgDay / dayKg : 0;
  const transportPayKg = dayKg > 0 ? bands.reduce((s, b) => s + b.share * b.inrPerKg, 0) : null;
  const meanSlabPayKg = Number.isFinite(weightedKm) ? transportPay(weightedKm) : null; // labelled comparison only
  const concentration = buyerConcentration(rows);
  const baseAbs = OUTLET_ABSORPTION_KG_DAY.cng[absorption];
  return {
    rows, outletsUsed: rows.length, outletsNeeded: dayKg > 0 ? Math.ceil(dayKg / baseAbs) : 0,
    allocatedKgDay: allocated, shortfallKgDay: left, shortfallPct: dayKg > 0 ? left / dayKg * 100 : 0,
    freeCapacityKgDay,
    weightedKm, weightedKmNoCompetition, nearestKm: rows[0]?.roadKm ?? null, farthestKm: rows.at(-1)?.roadKm ?? null,
    detour, maxKm, bands, transportPayKg, meanSlabPayKg, competitorsConsidered,
    crossStateOutlets, ineligibleSkipped, concentration, perOutletPay: true,
  };
}

/** Radius ladder for cascade screening: stations, free capacity after competition, coverage, weighted km, transport slab. */
export function cascadeRadiusLadder(outlets, dayKg, opts = {}) {
  const radii = opts.ladderKm || CASCADE_COMPETITION.ladderKm || [15, 25, 50, 75];
  const detour = opts.detour ?? DETOUR.base;
  return radii.map(radiusKm => {
    const a = cascadeAllocation(outlets, dayKg, { ...opts, maxKm: radiusKm });
    const reached = (outlets || []).filter(o => Number.isFinite(o?.d) && o.d * detour <= radiusKm);
    return {
      radiusKm,
      stationsReached: reached.length,
      freeCapacityKgDay: Math.round(a.freeCapacityKgDay * 10) / 10,
      shareCovered: dayKg > 0 ? Math.min(1, a.allocatedKgDay / dayKg) : 0,
      weightedKm: a.weightedKm,
      transportPayKg: a.transportPayKg,
      note: radiusKm <= 50 ? '0–50 km earns ₹0 transport pay; haul cost is borne by the producer' : null,
    };
  });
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

/** Compression plus (cascade only) transport payment for a route, ₹/kg. Unverified under ACP.
 * `transportOverride` is the volume-weighted payment across outlets (cascadeAllocation().transportPayKg), used instead of one slab at the mean distance. */
export function deliveryCredit(route, oneWayRoadKm, cfg = DELIVERY_PAY, transportOverride = null) {
  const compression = cfg.compression[route] ?? 0;
  const transport = !cfg.transportRoutes.includes(route) ? 0 : Number.isFinite(transportOverride) ? transportOverride : transportPay(oneWayRoadKm, cfg.transportBands);
  return compression + transport;
}

// Pipeline connection planning values by target. Trunk tap-offs need high-pressure hot-tap / valve works
// and longer approvals than a CGD steel-network tie-in. Unit costs are planning allowances, not quotes.
export const PIPELINE = {
  // Pipelines follow the shortest justifiable route (DPI asks for justification otherwise).
  routeFactor: { base: 1.15, low: 1.1, high: 1.3 },
  // Steel spur ₹1 cr/km is the GOBARdhan / Marga Excel costing norm; skid ₹2.5 cr matches the Excel injection skid prior.
  cgd: { rateLakhKm: [100, 60, 200], skidLakh: [250, 150, 350], leadMonths: [9, 6, 12], label: 'nearest city gate (network lead only)' },
  // Trunk adds a hot tap (≈ ₹12 lakh service, GeM 2024) on top of the ₹2.5 Cr Excel skid prior.
  // Display lead stays longer than CGD for operator/cluster works; Model 8.1 overwrites pipelineLeadMonths
  // with the 6–12 month post-COD injection window from interim_injection_81.
  trunk: { rateLakhKm: [100, 60, 200], skidLakh: [262, 160, 400], leadMonths: [18, 12, 30], label: 'nearest listed trunk tap-off' },
};
/** Planning pipeline option for one target from the straight-line distance to its lead. */
/** Handbook CGD connectivity financial assistance (H8/4.1.5, 4.1.8): 50% of the connectivity cost, capped at the steel norm
 * (Rs 1 cr/km, so Rs 50 lakh/km) and limited to 75 km. Only the pipe is aided; compression skid and metering are not.
 * The planning pipe rate is treated as steel. Returns Rs. */
export function cgdConnectivityAid(km, pipeInr, policy = HANDBOOK_POLICY_2026) {
  const share = policy.cgdPipeFaShare.value, norm = policy.cgdSteelNormCrKm.value * 1e7, maxKm = policy.cgdMaxDistKm.value;
  if (!(km > 0) || !(pipeInr > 0)) return 0;
  return Math.max(0, Math.min(share * norm * Math.min(km, maxKm), share * pipeInr));
}

export function pipelineOption(target, straightKm) {
  const P = PIPELINE[target === 'cgd' ? 'cgd' : 'trunk'], d = Number.isFinite(straightKm) ? straightKm : 25, R = PIPELINE.routeFactor;
  const km = Math.max(0.1, d * R.base), rate = P.rateLakhKm[0], skid = P.skidLakh[0];
  return { target: target === 'cgd' ? 'cgd' : 'trunk', straightKm: Number.isFinite(straightKm) ? straightKm : null, km, kmLow: Math.max(0.1, d * R.low), kmHigh: d * R.high,
    rateLakhKm: rate, rateLow: P.rateLakhKm[1], rateHigh: P.rateLakhKm[2], skidLakh: skid, skidLow: P.skidLakh[1], skidHigh: P.skidLakh[2],
    leadMonths: P.leadMonths[0], leadLow: P.leadMonths[1], leadHigh: P.leadMonths[2], annualLakh: (km * rate + skid) * 0.02, label: P.label };
}
