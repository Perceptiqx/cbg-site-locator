/**
 * Model 9.0 cascade logistics — fleet, cascades and GAIL slabs computed live for the pin.
 * Replaces the workbook hire line 1.5 + 0.08 × km.
 *
 * Every planning input carries a source note and stays `unverified` until a quote is entered.
 */

import { TRANSPORT_PAY_BANDS, COMPRESSION_PAY } from '../config/model-config.js';

const fin = v => Number.isFinite(v);

/** Default priors (Model 9.0). Status is unverified until a supplier quote replaces the value. */
export const CASCADE_PRIORS_90 = {
  fillBar: { value: 250, unit: 'bar', status: 'unverified', source: 'Planning fill pressure for Type-I cascades; confirm with OEM quote' },
  usableKgTypeI: { value: 800, unit: 'kg', status: 'unverified', source: 'Usable kg per 4,500 water-litre Type I cascade (planning); confirm with fill test' },
  usableKgTypeIV: { value: null, unit: 'kg', status: 'unverified', source: 'Type IV cascade option — capacity unverified until vendor quote' },
  cascadeType: { value: 'typeI', unit: 'enum', status: 'unverified', source: 'Default Type I; Type IV selectable when usable kg is quoted' },
  kgPerStationDay: { value: 1000, unit: 'kg/day', status: 'unverified', source: 'Planning CBG uptake per CNG station; per-station override allowed' },
  cascadeCapexLakh: { value: 26, unit: 'lakh INR', status: 'unverified', source: 'Cascade capital ₹26 lakh each (planning); replace with GeM/OEM quote' },
  truckCapexLakh: { value: 35, unit: 'lakh INR', status: 'unverified', source: 'Truck capital ₹35 lakh each (planning); replace with dealer quote' },
  capitalRecovery: { value: 0.1315, unit: 'fraction/yr', status: 'unverified', source: 'Capital recovery factor 0.1315 (planning annuity)' },
  speedKmh: { value: 35, unit: 'km/h', status: 'unverified', source: 'Average road speed including rural legs' },
  swapHours: { value: 0.75, unit: 'h', status: 'unverified', source: 'Drop-and-swap time at station' },
  fillBufferHours: { value: 0.25, unit: 'h', status: 'unverified', source: 'Plant fill buffer per cycle' },
  workingHours: { value: 20, unit: 'h/day', status: 'unverified', source: 'Working hours per truck-day (two-shift)' },
  spare: { value: 0.15, unit: 'fraction', status: 'unverified', source: 'Fleet spare 15%' },
  driversPerTruck: { value: 2, unit: 'count', status: 'unverified', source: 'Two drivers per truck (two-shift)' },
  reliefPerTrucks: { value: 4, unit: 'trucks', status: 'unverified', source: 'One relief driver per four trucks' },
  driverLakhYr: { value: 3, unit: 'lakh INR/yr', status: 'unverified', source: 'Driver cost ₹3 lakh/yr including benefits' },
  dieselInrPerL: { value: 95, unit: 'INR/L', status: 'unverified', source: 'Diesel ₹95/L planning; revise with pump receipt' },
  kmPerLitre: { value: 4, unit: 'km/L', status: 'unverified', source: 'Truck fuel economy 4 km/L laden average' },
  tollsInrPerKm: { value: 0, unit: 'INR/km', status: 'unverified', source: 'Tolls ₹/vehicle-km — enter from route quotes (default 0 until quoted)' },
  truckFixedLakhYr: { value: 2.5, unit: 'lakh INR/yr', status: 'unverified', source: 'Truck insurance, permits and maintenance ₹2.5 lakh/yr' },
  cascadeMaintPct: { value: 0.03, unit: 'fraction/yr', status: 'unverified', source: 'Cascade maintenance + hydro-test 3%/yr of cascade capital' },
  plantFillingPanelLakhYr: { value: 20, unit: 'lakh INR/yr', status: 'unverified', source: 'Plant filling panel O&M ₹20 lakh/yr' },
  escalateFuel: { value: 0.04, unit: 'fraction/yr', status: 'unverified', source: 'Fuel escalation 4%/yr (cash-flow years after year 1)' },
  escalateWages: { value: 0.06, unit: 'fraction/yr', status: 'unverified', source: 'Wage escalation 6%/yr' },
  escalateMaint: { value: 0.05, unit: 'fraction/yr', status: 'unverified', source: 'Maintenance escalation 5%/yr' },
  compressionPayInrPerKg: {
    value: COMPRESSION_PAY?.cascade ?? 8,
    unit: 'INR/kg',
    status: 'unverified',
    source: 'GAIL compression payment ₹8/kg — flat; revised each scheme period',
  },
  operatingDays: { value: 330, unit: 'days/yr', status: 'unverified', source: 'Operating days for annualisation' },
  maxOneWayKm: { value: 100, unit: 'km', status: 'unverified', source: 'Cascade search radius 100 km road' },
};

/** Flatten priors into a numeric options bag (overrideable). */
export function cascadeOpts(overrides = {}, priors = CASCADE_PRIORS_90) {
  const o = {};
  for (const [k, meta] of Object.entries(priors)) o[k] = meta.value;
  for (const [k, v] of Object.entries(overrides || {})) {
    if (v != null && (typeof v !== 'number' || Number.isFinite(v))) o[k] = v;
  }
  return o;
}

/** Transport payment ₹/kg for one-way road km (nil ≤50, 1.5 for 50–75, 2.5 above 75). */
export function cascadeTransportPay(oneWayKm, bands = TRANSPORT_PAY_BANDS) {
  const km = Math.max(0, +oneWayKm || 0);
  const hit = (bands || []).find(b => b.maxKm == null || km <= b.maxKm);
  return hit ? hit.inrPerKg : 0;
}

/** Usable kg per cascade trip for the selected cascade type. */
export function usableKgPerCascade(opts) {
  if (opts.cascadeType === 'typeIV' && fin(opts.usableKgTypeIV) && opts.usableKgTypeIV > 0) return opts.usableKgTypeIV;
  return Math.max(1, +opts.usableKgTypeI || 800);
}

/**
 * Rank stations within max km by road distance (nearest first).
 * Each station: { name, operator, ga, lat, lon, type, roadKm?, straightKm?, kgDay?, sourceUrl? }.
 * When roadKm is missing, uses straightKm × detour (default 1.35) as the planning road distance.
 */
export function rankCascadeStations(stations, { maxKm = 100, detour = 1.35 } = {}) {
  return (stations || [])
    .map(s => {
      const straight = fin(s.straightKm) ? s.straightKm : (fin(s.d) ? s.d : null);
      const road = fin(s.roadKm) ? s.roadKm : (fin(straight) ? straight * detour : null);
      return { ...s, straightKm: straight, roadKm: road };
    })
    .filter(s => fin(s.roadKm) && s.roadKm <= maxKm)
    .sort((a, b) => a.roadKm - b.roadKm || String(a.name || '').localeCompare(String(b.name || '')));
}

/**
 * Allocate plant dayKg to nearest stations (each capped at kgPerStationDay or override).
 * Returns rows with trips/day and cycle hours.
 */
export function allocateToStations(stations, dayKg, opts = {}) {
  const O = cascadeOpts(opts);
  const ranked = rankCascadeStations(stations, { maxKm: O.maxOneWayKm, detour: opts.detour ?? 1.35 });
  const usable = usableKgPerCascade(O);
  const speed = Math.max(1, O.speedKmh);
  const cycleExtra = O.swapHours + O.fillBufferHours;
  let left = Math.max(0, dayKg || 0);
  const rows = [];
  for (const s of ranked) {
    if (left <= 0) break;
    const cap = fin(s.kgDay) ? s.kgDay : (fin(s.absorptionKgDay) ? s.absorptionKgDay : O.kgPerStationDay);
    const kg = Math.min(Math.max(0, cap), left);
    if (kg <= 0) continue;
    left -= kg;
    const trips = kg / usable;
    const cycleHours = 2 * s.roadKm / speed + cycleExtra;
    const transportPayKg = cascadeTransportPay(s.roadKm);
    const compressionPayKg = O.compressionPayInrPerKg;
    rows.push({
      name: s.name, operator: s.operator, ga: s.ga || s.ga_code || null, type: s.type || 'cng',
      lat: s.lat, lon: s.lon, sourceUrl: s.sourceUrl || s.source || null,
      roadKm: s.roadKm, straightKm: s.straightKm, kgDay: kg, capacityKgDay: cap,
      trips, cycleHours, truckHours: trips * cycleHours,
      transportPayKg, compressionPayKg, gailPayKg: compressionPayKg + transportPayKg,
    });
  }
  const allocated = rows.reduce((s, r) => s + r.kgDay, 0);
  return {
    rows,
    stationsUsed: rows.length,
    allocatedKgDay: allocated,
    shortfallKgDay: left,
    shortfallPct: dayKg > 0 ? left / dayKg * 100 : 0,
    placeableShare: dayKg > 0 ? allocated / dayKg : 0,
    usableKg: usable,
    weightedRoadKm: allocated > 0 ? rows.reduce((s, r) => s + r.kgDay * r.roadKm, 0) / allocated : null,
    gailPayKg: allocated > 0
      ? rows.reduce((s, r) => s + r.kgDay * r.gailPayKg, 0) / allocated
      : O.compressionPayInrPerKg,
  };
}

/** Fleet and cascade counts from allocated station rows. */
export function sizeCascadeFleet(alloc, opts = {}) {
  const O = cascadeOpts(opts);
  const hours = alloc.rows.reduce((s, r) => s + r.truckHours, 0);
  const trucks = hours > 0 ? Math.ceil(hours / O.workingHours * (1 + O.spare)) : 0;
  const stations = alloc.stationsUsed;
  const cascades = trucks > 0 || stations > 0
    ? Math.ceil((stations + 2 * trucks) * (1 + O.spare))
    : 0;
  const drivers = trucks > 0
    ? O.driversPerTruck * trucks + Math.floor(trucks / O.reliefPerTrucks)
    : 0;
  return { trucks, cascades, drivers, truckHoursDay: hours, stations };
}

/**
 * Annual cascade cost and ₹/kg (year-1, before escalation).
 * Gross = cost before GAIL payments; net = gross − volume-weighted GAIL income.
 */
export function cascadeAnnualCost(alloc, fleet, opts = {}) {
  const O = cascadeOpts(opts);
  const days = Math.max(1, O.operatingDays || 330);
  const annualKgOverride = fin(opts.annualKg) ? opts.annualKg : null;
  const truckCapex = fleet.trucks * O.truckCapexLakh * 1e5;
  const cascadeCapex = fleet.cascades * O.cascadeCapexLakh * 1e5;
  const truckCr = truckCapex * O.capitalRecovery;
  const cascadeCr = cascadeCapex * O.capitalRecovery;
  const cascadeMaint = cascadeCapex * O.cascadeMaintPct;
  const drivers = fleet.drivers * O.driverLakhYr * 1e5;
  // Round-trip km/day × days × (diesel + tolls).
  const kmDay = alloc.rows.reduce((s, r) => s + r.trips * 2 * r.roadKm, 0);
  const fuel = kmDay * days / Math.max(0.1, O.kmPerLitre) * O.dieselInrPerL;
  const tolls = kmDay * days * O.tollsInrPerKm;
  const truckFixed = fleet.trucks * O.truckFixedLakhYr * 1e5;
  const panel = O.plantFillingPanelLakhYr * 1e5;
  const annual = truckCr + cascadeCr + cascadeMaint + drivers + fuel + tolls + truckFixed + panel;
  const allocatedKgDay = alloc.allocatedKgDay;
  // Optional annualKg override (sanity / PLF): otherwise allocated × days.
  const annualKg = annualKgOverride > 0 ? annualKgOverride : allocatedKgDay * days;
  const grossKg = annualKg > 0 ? annual / annualKg : null;
  const gailPayKg = alloc.gailPayKg;
  const netKg = grossKg != null ? grossKg - gailPayKg : null;
  return {
    annualInr: annual,
    annualCr: annual / 1e7,
    lines: {
      truckCapitalRecovery: truckCr,
      cascadeCapitalRecovery: cascadeCr,
      cascadeMaintenance: cascadeMaint,
      drivers,
      fuel,
      tolls,
      truckInsurancePermitsMaint: truckFixed,
      plantFillingPanel: panel,
    },
    capexInr: truckCapex + cascadeCapex,
    capexCr: (truckCapex + cascadeCapex) / 1e7,
    truckCapexCr: truckCapex / 1e7,
    cascadeCapexCr: cascadeCapex / 1e7,
    grossInrPerKg: grossKg,
    gailPayInrPerKg: gailPayKg,
    netInrPerKg: netKg,
    annualKg,
    kmDay,
    escalation: { fuel: O.escalateFuel, wages: O.escalateWages, maintenance: O.escalateMaint },
    gailPayNote: 'GAIL compression + transport payments are flat and revised each scheme period',
  };
}

/**
 * Full cascade logistics for a pin: allocate → fleet → annual cost.
 * `dayKg` is utilised plant output (tpd × 1000 × util).
 * Pass only the first `stationLimit` ranked stations when blending (k nearest).
 */
export function cascadeLogistics({ stations = [], dayKg, stationLimit = null, opts = {} } = {}) {
  const O = cascadeOpts(opts);
  let list = stations;
  if (fin(stationLimit) && stationLimit >= 0) {
    list = rankCascadeStations(stations, { maxKm: O.maxOneWayKm, detour: opts.detour ?? 1.35 }).slice(0, stationLimit);
  }
  const alloc = allocateToStations(list, dayKg, { ...O, detour: opts.detour });
  const fleet = sizeCascadeFleet(alloc, O);
  const cost = cascadeAnnualCost(alloc, fleet, { ...O, annualKg: opts.annualKg, detour: opts.detour });
  return {
    version: '9.0',
    alloc,
    fleet,
    cost,
    priors: CASCADE_PRIORS_90,
    opts: O,
    absorbsAll: alloc.shortfallKgDay <= 1e-6,
    placeableShare: alloc.placeableShare,
    stationsWithin100: rankCascadeStations(stations, { maxKm: O.maxOneWayKm, detour: opts.detour ?? 1.35 }).length,
  };
}

/** Escalate a year-1 cost line for cash-flow year n (1-indexed). */
export function escalateLine(year1Inr, rate, year) {
  const y = Math.max(1, Math.floor(year || 1));
  return year1Inr * Math.pow(1 + (rate || 0), y - 1);
}
