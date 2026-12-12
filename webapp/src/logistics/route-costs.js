/**
 * Model 9.1 — shared delivery / compression / connection-capital lines.
 * Used by the route engine and by economics() so money and score share one cost model.
 */

import { cascadeLogistics } from './cascade.js';
import { pipelineLogistics, cascadeCompressionEnergyKg, PIPELINE_PRIORS_90 } from './pipeline.js';
import { MARGA_15TPD } from '../config/model-config.js';

const fin = v => Number.isFinite(v);

export function dayKgOf(I) {
  return (+I.tpd || 15) * 1000 * ((+I.utilisationPct || 90) / 100);
}

export function annualKgOf(I) {
  return dayKgOf(I) * Math.max(1, +I.days || 330);
}

function pipeReachKm(target) {
  return target === 'trunk' ? 20 : 40;
}

function pipeCtx(I) {
  return {
    tpd: I.tpd, days: I.days, utilisationPct: I.utilisationPct,
    interestPct: I.interestPct, years: I.years, tariff: I.tariff,
    powerFactor: I.powerFactor,
    readyYear: I.pipelineReadyYear ?? I[`pipelineReadyYear_${I.pipelineTarget}`],
  };
}

/** Pipeline-only cost lines (trunk or cgd). */
export function pipelineCostLines(I, target, straightKm) {
  const mode = target === 'cgd' ? 'cgd' : 'trunk';
  const P = pipelineLogistics(mode, straightKm, pipeCtx(I));
  const reach = pipeReachKm(mode);
  const inReach = fin(straightKm) && straightKm > 0 && straightKm <= reach;
  const deliveryNetKg = (P.capitalRecoveryKg || 0) + (P.omKg || 0) - P.gailPayKg;
  const cascadeComp = cascadeCompressionEnergyKg(I);
  return {
    id: mode,
    mode,
    pipelineMode: mode,
    eligible: inReach,
    kgDayPipeline: inReach ? dayKgOf(I) : 0,
    kgDayCascade: 0,
    cascadeStations: 0,
    deliveryNetKg: inReach ? deliveryNetKg : null,
    deliveryGrossKg: inReach ? P.grossInrPerKg : null,
    deliveryCapitalKg: inReach ? (P.capitalRecoveryKg || 0) : null,
    gailPayKg: P.gailPayKg,
    compressionKwhKg: PIPELINE_PRIORS_90.pipelineCompressionKwhKg.value,
    compressionEnergyKg: P.compressionEnergyKg,
    powerAdjKg: P.compressionEnergyKg - cascadeComp,
    connectionCapexCr: P.netCapitalCr,
    pipelineCapexCr: P.netCapitalCr,
    cascadeCapexCr: 0,
    _pipeline: P,
    _cascade: null,
  };
}

/** Cascade-only (or k-station subset) cost lines. */
export function cascadeCostLines(I, stations, { stationLimit = null, cascadeOpts = {} } = {}) {
  const opts = { ...cascadeOpts, operatingDays: I.days || 330 };
  const C = cascadeLogistics({
    stations,
    dayKg: dayKgOf(I),
    stationLimit,
    opts,
  });
  const haulNet = (C.cost.grossInrPerKg ?? 0) - (C.cost.gailPayInrPerKg ?? 0);
  const eligible = stationLimit == null ? C.absorbsAll : C.placeableShare >= 0.999;
  return {
    id: stationLimit == null ? 'cascade' : `cascade-k${stationLimit}`,
    mode: 'cascade',
    pipelineMode: null,
    eligible,
    kgDayPipeline: 0,
    kgDayCascade: C.alloc.allocatedKgDay,
    cascadeStations: C.alloc.stationsUsed,
    placeableShare: C.placeableShare,
    deliveryNetKg: haulNet,
    deliveryGrossKg: C.cost.grossInrPerKg,
    deliveryCapitalKg: 0,
    gailPayKg: C.cost.gailPayInrPerKg,
    compressionKwhKg: PIPELINE_PRIORS_90.cascadeCompressionKwhKg.value,
    compressionEnergyKg: cascadeCompressionEnergyKg(I),
    powerAdjKg: 0,
    connectionCapexCr: C.cost.capexCr,
    pipelineCapexCr: 0,
    cascadeCapexCr: C.cost.capexCr,
    _pipeline: null,
    _cascade: C,
  };
}

/** Blend = pipeline kg/day + cascade kg/day, each with own delivery / compression / capital / GAIL pay. */
export function blendCostLines(I, stations, target, straightKm, k, cascadeOpts = {}) {
  const mode = target === 'cgd' ? 'cgd' : 'trunk';
  const reach = pipeReachKm(mode);
  if (!(fin(straightKm) && straightKm > 0 && straightKm <= reach) || !(k > 0)) {
    return {
      id: `blend-${mode}-k${k}`,
      mode: 'blend',
      pipelineMode: mode,
      eligible: false,
      kgDayPipeline: 0,
      kgDayCascade: 0,
      cascadeStations: k,
      deliveryNetKg: null,
      deliveryGrossKg: null,
      deliveryCapitalKg: null,
      gailPayKg: null,
      compressionKwhKg: null,
      compressionEnergyKg: null,
      powerAdjKg: null,
      connectionCapexCr: null,
      pipelineCapexCr: 0,
      cascadeCapexCr: 0,
      _pipeline: null,
      _cascade: null,
    };
  }
  const dayKg = dayKgOf(I);
  const P = pipelineLogistics(mode, straightKm, { ...pipeCtx(I), readyYear: I.pipelineReadyYear });
  const pipeDeliveryNet = (P.capitalRecoveryKg || 0) + (P.omKg || 0) - P.gailPayKg;
  const powerAdjPipe = P.compressionEnergyKg - cascadeCompressionEnergyKg(I);
  const opts = { ...cascadeOpts, operatingDays: I.days || 330 };
  const C = cascadeLogistics({
    stations,
    dayKg,
    stationLimit: k,
    opts,
  });
  const casKg = C.alloc.allocatedKgDay;
  const pipeKg = Math.max(0, dayKg - casKg);
  const placeable = dayKg > 0 ? Math.min(1, (casKg + pipeKg) / dayKg) : 0;
  const casHaulNet = (C.cost.grossInrPerKg ?? 0) - (C.cost.gailPayInrPerKg ?? 0);
  const wNet = dayKg > 0 ? (pipeKg * pipeDeliveryNet + casKg * casHaulNet) / dayKg : null;
  const wGross = dayKg > 0
    ? (pipeKg * P.grossInrPerKg + casKg * (C.cost.grossInrPerKg || 0)) / dayKg
    : null;
  const wCapital = dayKg > 0
    ? (pipeKg * (P.capitalRecoveryKg || 0) + casKg * 0) / dayKg
    : null;
  const wGail = dayKg > 0
    ? (pipeKg * P.gailPayKg + casKg * (C.cost.gailPayInrPerKg || 0)) / dayKg
    : null;
  const pipeShare = dayKg > 0 ? pipeKg / dayKg : 0;
  const casShare = dayKg > 0 ? casKg / dayKg : 0;
  const pipeKwh = PIPELINE_PRIORS_90.pipelineCompressionKwhKg.value;
  const casKwh = PIPELINE_PRIORS_90.cascadeCompressionKwhKg.value;
  const compressionKwhKg = pipeShare * pipeKwh + casShare * casKwh;
  const cascadeComp = cascadeCompressionEnergyKg(I);
  const compressionEnergyKg = pipeShare * P.compressionEnergyKg + casShare * cascadeComp;
  const powerAdjKg = pipeShare * powerAdjPipe;
  return {
    id: `blend-${mode}-k${k}`,
    mode: 'blend',
    pipelineMode: mode,
    eligible: placeable >= 0.999,
    kgDayPipeline: pipeKg,
    kgDayCascade: casKg,
    cascadeStations: k,
    placeableShare: placeable,
    deliveryNetKg: wNet,
    deliveryGrossKg: wGross,
    deliveryCapitalKg: wCapital,
    gailPayKg: wGail,
    compressionKwhKg,
    compressionEnergyKg,
    powerAdjKg,
    connectionCapexCr: P.netCapitalCr + C.cost.capexCr,
    pipelineCapexCr: P.netCapitalCr,
    cascadeCapexCr: C.cost.capexCr,
    _pipeline: P,
    _cascade: C,
  };
}

/**
 * Resolve cost lines for a route id (trunk|cgd|cascade|blend-<pipe>-k<n>).
 * @returns {object|null}
 */
export function costLinesForRouteId(I, routeId, { stations = null, cascadeOpts = {} } = {}) {
  if (!routeId || routeId === 'best') return null;
  const list = stations || I.cascadeStations || I.estimates?.inputs?.cascadeStations
    || (I.analysis?.cascadeOutlets || []).map(o => ({
      name: o.name, operator: o.operator, ga: o.ga, lat: o.lat, lon: o.lon,
      type: o.type, straightKm: o.d, roadKm: o.roadKm,
      absorptionKgDay: o.absorptionKgDay, kgDay: o.kgDay,
    }));
  const A = I.analysis || {};
  const tapKm = fin(I.tapRoadKm) ? I.tapRoadKm : (fin(A.tapoff?.d) ? A.tapoff.d * 1.35 : null);
  const cgsKm = fin(A.cgs?.d) ? A.cgs.d : null;
  const opts = { ...(I.cascadeOpts || {}), ...cascadeOpts };

  if (routeId === 'trunk') return pipelineCostLines(I, 'trunk', tapKm);
  if (routeId === 'cgd') return pipelineCostLines(I, 'cgd', cgsKm);
  if (routeId === 'cascade') return cascadeCostLines(I, list, { cascadeOpts: opts });

  const m = /^blend-(trunk|cgd)-k(\d+)$/.exec(routeId);
  if (m) {
    const target = m[1];
    const k = +m[2];
    const km = target === 'cgd' ? cgsKm : tapKm;
    return blendCostLines(I, list, target, km, k, opts);
  }
  return null;
}

/** Process + route compression kWh/kg (workbook prior). */
export function routeKwhPerKg(compressionKwhKg) {
  const process = MARGA_15TPD?.power?.processKwhPerKg ?? 1.5;
  return process + (fin(compressionKwhKg) ? compressionKwhKg : (PIPELINE_PRIORS_90.cascadeCompressionKwhKg.value));
}

/**
 * Patch inputs so economics()/delivery() use shared route cost lines.
 * Keeps deliveryMode as cascade|cgd|trunk for legacy callers; blend stays on pipelineMode for chips.
 * @param {object} [ctx] optional { analysis, stations, cascadeOpts } when I lacks them
 */
export function inputsForRoute(I, routeIdOrOption, ctx = {}) {
  const id = typeof routeIdOrOption === 'string' ? routeIdOrOption : routeIdOrOption?.id;
  if (!id || id === 'best') return { ...I, route: I.route || 'best' };
  const bag = {
    ...I,
    analysis: ctx.analysis || I.analysis,
    cascadeStations: ctx.stations || I.cascadeStations,
    cascadeOpts: ctx.cascadeOpts || I.cascadeOpts,
  };
  const lines = costLinesForRouteId(bag, id, {
    stations: bag.cascadeStations,
    cascadeOpts: bag.cascadeOpts,
  });
  if (!lines || !fin(lines.deliveryNetKg)) {
    // Fall back to simple mode when lines cannot be built.
    const mode = id === 'cgd' || id === 'trunk' || id === 'cascade' ? id
      : (typeof routeIdOrOption === 'object' && routeIdOrOption.pipelineMode) || 'trunk';
    return {
      ...I,
      analysis: bag.analysis,
      route: id,
      deliveryMode: mode === 'blend' ? (routeIdOrOption.pipelineMode || 'trunk') : mode,
    };
  }
  const deliveryMode = lines.mode === 'blend'
    ? (lines.pipelineMode || 'trunk')
    : (lines.mode === 'cascade' ? 'cascade' : lines.mode);
  const kwh = routeKwhPerKg(lines.compressionKwhKg);
  return {
    ...I,
    analysis: bag.analysis,
    cascadeStations: bag.cascadeStations,
    route: id,
    deliveryMode,
    pipelineTarget: lines.pipelineMode || I.pipelineTarget || 'trunk',
    kwhPerKg: kwh,
    routeCost: {
      routeId: id,
      mode: lines.mode,
      pipelineMode: lines.pipelineMode,
      kgDayPipeline: lines.kgDayPipeline,
      kgDayCascade: lines.kgDayCascade,
      cascadeStations: lines.cascadeStations,
      deliveryNetKg: lines.deliveryNetKg,
      deliveryGrossKg: lines.deliveryGrossKg,
      deliveryCapitalKg: lines.deliveryCapitalKg,
      gailPayKg: lines.gailPayKg,
      compressionKwhKg: lines.compressionKwhKg,
      compressionEnergyKg: lines.compressionEnergyKg,
      powerAdjKg: lines.powerAdjKg,
      connectionCapexCr: lines.connectionCapexCr,
      pipelineCapexCr: lines.pipelineCapexCr,
      cascadeCapexCr: lines.cascadeCapexCr,
    },
  };
}
