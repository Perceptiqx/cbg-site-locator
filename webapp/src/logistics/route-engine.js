/**
 * Model 9.0 route engine — pipeline alone, cascade alone, and pipeline+cascade blends.
 * Winner = highest annual net margin (₹ cr/yr); tie within 2% → prefer pipeline.
 * Phasing: pipeline ready year > 1 → cascade (up to station capacity) until ready.
 */

import { cascadeLogistics } from './cascade.js';
import { pipelineLogistics, cascadeCompressionEnergyKg, PIPELINE_PRIORS_90 } from './pipeline.js';
import { MARGA_15TPD, PRICE_SCHEMES, DEFAULT_PRICE_SCHEME } from '../config/model-config.js';

const fin = v => Number.isFinite(v);
export const TIE_FRAC = 0.02;
export const PIPELINE_CERTAINTY = 1.0;
export const CASCADE_CERTAINTY = 0.8;

function priceKgOf(I) {
  if (fin(I?.priceKg)) return I.priceKg;
  const scheme = PRICE_SCHEMES?.[I?.priceScheme || DEFAULT_PRICE_SCHEME] || PRICE_SCHEMES?.acp_gobardhan;
  return scheme ? (scheme.inrPerMmbtu || 0) * (scheme.mmbtuPerKg || 0.052) : 110;
}

function dayKgOf(I) {
  return (+I.tpd || 15) * 1000 * ((+I.utilisationPct || 90) / 100);
}

function annualKgOf(I) {
  return dayKgOf(I) * Math.max(1, +I.days || 330);
}

/** Site cash lines excluding delivery (feed + power at cascade compression + capital + site works). */
function baseLines(I) {
  const E = I.economics || I.basisEconomics || {};
  return {
    feed: E.costs?.feedstock ?? 30,
    power: E.costs?.power ?? 14,
    capital: E.costs?.capital ?? 20,
    site: fin(I.siteWorksKg) ? I.siteWorksKg : 0,
  };
}

/**
 * Annual margin ₹ cr when `deliveryNetKg` is delivery cost net of GAIL payments
 * (excluding compression energy already in power) and `powerAdjKg` shifts power vs cascade basis.
 * Model 9.0.1: when placeable share < 1, capital + site works stay on full output
 * (fixed costs do not drop with unsold gas). Variable lines scale with sold kg.
 */
function marginOf(I, { deliveryNetKg, placeableShare, powerAdjKg = 0 }) {
  const share = Math.max(0, Math.min(1, placeableShare ?? 0));
  const full = annualKgOf(I);
  const sold = full * share;
  const B = baseLines(I);
  const varKg = B.feed + B.power + powerAdjKg + (deliveryNetKg || 0);
  const fixedKg = B.capital + B.site;
  const annualMarginCr = (sold * (priceKgOf(I) - varKg) - full * fixedKg) / 1e7;
  const costKg = sold > 0 ? varKg + fixedKg * (full / sold) : null;
  const marginKg = sold > 0 ? priceKgOf(I) - costKg : null;
  return { annualMarginCr, marginKg, costKg, soldKg: sold, fullKg: full, fixedKg, varKg };
}

function strip(row) {
  if (!row) return null;
  const { _cascade, _pipeline, eligible, ...rest } = row;
  return { ...rest, eligible: !!eligible };
}

function pipeReachKm(target) {
  return target === 'trunk' ? 20 : 40;
}

function pipelineRow(I, target, straightKm) {
  const P = pipelineLogistics(target, straightKm, {
    tpd: I.tpd, days: I.days, utilisationPct: I.utilisationPct,
    interestPct: I.interestPct, years: I.years, tariff: I.tariff,
    powerFactor: I.powerFactor,
    readyYear: I.pipelineReadyYear ?? I[`pipelineReadyYear_${target}`],
  });
  const reach = pipeReachKm(target);
  const inReach = fin(straightKm) && straightKm > 0 && straightKm <= reach;
  if (!inReach) {
    return {
      id: target,
      option: P.label,
      mode: target,
      pipelineMode: target,
      kgDayPipeline: 0,
      kgDayCascade: 0,
      cascadeStations: 0,
      placeableShare: 0,
      netDeliveryKg: null,
      grossDeliveryKg: null,
      annualMarginCr: null,
      marginKg: null,
      capexCr: P.netCapitalCr,
      certainty: 0,
      phasing: null,
      label: `${P.label} — no mapped entry within ${reach} km`,
      chosen: false,
      eligible: false,
      _pipeline: P,
    };
  }
  const deliveryNet = (P.capitalRecoveryKg || 0) + (P.omKg || 0) - P.gailPayKg;
  const powerAdj = P.compressionEnergyKg - cascadeCompressionEnergyKg(I);
  const M = marginOf(I, { deliveryNetKg: deliveryNet, placeableShare: 1, powerAdjKg: powerAdj });
  const ready = P.readyYear;
  return {
    id: target,
    option: P.label,
    mode: target,
    pipelineMode: target,
    kgDayPipeline: dayKgOf(I),
    kgDayCascade: 0,
    cascadeStations: 0,
    placeableShare: 1,
    netDeliveryKg: deliveryNet + P.compressionEnergyKg,
    grossDeliveryKg: P.grossInrPerKg,
    annualMarginCr: M.annualMarginCr,
    marginKg: M.marginKg,
    costKg: M.costKg,
    capexCr: P.netCapitalCr,
    certainty: PIPELINE_CERTAINTY,
    phasing: ready > 1 ? { readyYear: ready, cascadeYears: ready - 1 } : null,
    label: ready > 1 ? `Cascade years 1-${ready - 1}, then ${P.label}` : P.label,
    chosen: false,
    eligible: true,
    _pipeline: P,
  };
}

function cascadeRow(I, stations, cascadeOpts) {
  const C = cascadeLogistics({
    stations,
    dayKg: dayKgOf(I),
    opts: { ...cascadeOpts, operatingDays: I.days || 330 },
  });
  const eligible = C.absorbsAll;
  const deliveryNet = (C.cost.netInrPerKg ?? 0); // already net of GAIL; compression energy sits in power
  // Gross haul only for delivery line when scoring net all-in with separate power.
  const haulNet = (C.cost.grossInrPerKg ?? 0) - (C.cost.gailPayInrPerKg ?? 0);
  const M = eligible
    ? marginOf(I, { deliveryNetKg: haulNet, placeableShare: 1 })
    : { annualMarginCr: null, marginKg: null, costKg: null };
  return {
    id: 'cascade',
    option: 'Cascade only',
    mode: 'cascade',
    pipelineMode: null,
    kgDayPipeline: 0,
    kgDayCascade: C.alloc.allocatedKgDay,
    cascadeStations: C.alloc.stationsUsed,
    placeableShare: C.placeableShare,
    netDeliveryKg: haulNet,
    grossDeliveryKg: C.cost.grossInrPerKg,
    annualMarginCr: M.annualMarginCr,
    marginKg: M.marginKg,
    costKg: M.costKg,
    capexCr: C.cost.capexCr,
    certainty: CASCADE_CERTAINTY * C.placeableShare,
    phasing: null,
    label: eligible
      ? `Cascade only · ${C.alloc.stationsUsed} stations · ${C.fleet.trucks} trucks`
      : `Cascade only (${Math.round(C.placeableShare * 100)}% placeable — needs pipeline or more stations)`,
    chosen: false,
    eligible,
    _cascade: C,
  };
}

function blendRows(I, stations, target, straightKm, cascadeOpts) {
  const reach = pipeReachKm(target);
  if (!(fin(straightKm) && straightKm > 0 && straightKm <= reach)) return [];
  const dayKg = dayKgOf(I);
  const probe = cascadeLogistics({ stations, dayKg: 0, opts: cascadeOpts });
  const n = probe.stationsWithin100;
  if (!(n > 0)) return [];

  const P = pipelineLogistics(target, straightKm, {
    tpd: I.tpd, days: I.days, utilisationPct: I.utilisationPct,
    interestPct: I.interestPct, years: I.years, tariff: I.tariff,
    powerFactor: I.powerFactor, readyYear: I.pipelineReadyYear,
  });
  const pipeDeliveryNet = (P.capitalRecoveryKg || 0) + (P.omKg || 0) - P.gailPayKg;
  const powerAdjPipe = P.compressionEnergyKg - cascadeCompressionEnergyKg(I);
  const ready = P.readyYear;
  const rows = [];

  for (let k = 1; k <= n; k++) {
    const C = cascadeLogistics({
      stations,
      dayKg,
      stationLimit: k,
      opts: { ...cascadeOpts, operatingDays: I.days || 330 },
    });
    const casKg = C.alloc.allocatedKgDay;
    const pipeKg = Math.max(0, dayKg - casKg);
    const placeable = dayKg > 0 ? Math.min(1, (casKg + pipeKg) / dayKg) : 0;
    const casHaulNet = (C.cost.grossInrPerKg ?? 0) - (C.cost.gailPayInrPerKg ?? 0);
    const wNet = dayKg > 0 ? (pipeKg * pipeDeliveryNet + casKg * casHaulNet) / dayKg : null;
    const wGross = dayKg > 0
      ? (pipeKg * P.grossInrPerKg + casKg * (C.cost.grossInrPerKg || 0)) / dayKg
      : null;
    const powerAdj = dayKg > 0 ? pipeKg / dayKg * powerAdjPipe : 0;
    const M = marginOf(I, { deliveryNetKg: wNet, placeableShare: placeable, powerAdjKg: powerAdj });
    const certainty = dayKg > 0
      ? pipeKg / dayKg * PIPELINE_CERTAINTY + casKg / dayKg * CASCADE_CERTAINTY
      : 0;
    rows.push({
      id: `blend-${target}-k${k}`,
      option: `Blend ${P.label} + ${k}-station cascade`,
      mode: 'blend',
      pipelineMode: target,
      kgDayPipeline: pipeKg,
      kgDayCascade: casKg,
      cascadeStations: k,
      placeableShare: placeable,
      netDeliveryKg: wNet,
      grossDeliveryKg: wGross,
      annualMarginCr: M.annualMarginCr,
      marginKg: M.marginKg,
      costKg: M.costKg,
      capexCr: P.netCapitalCr + C.cost.capexCr,
      certainty,
      phasing: ready > 1 ? { readyYear: ready, cascadeYears: ready - 1 } : null,
      label: ready > 1
        ? `Cascade years 1-${ready - 1}, then blend ${P.label} + ${k} stations`
        : `Blend ${P.label} + cascade (${k} nearest)`,
      chosen: false,
      eligible: placeable >= 0.999,
      _cascade: C,
      _pipeline: P,
    });
  }
  return rows;
}

function applyPhasing(I, row, stations, cascadeOpts) {
  if (!row?.eligible || !row.phasing || !(row.phasing.readyYear > 1)) return row;
  const years = Math.max(1, +I.years || 15);
  const R = row.phasing.readyYear;
  const casYears = Math.min(years, R - 1);
  const pipeYears = Math.max(0, years - casYears);
  const C = cascadeLogistics({
    stations,
    dayKg: dayKgOf(I),
    opts: { ...cascadeOpts, operatingDays: I.days || 330 },
  });
  const casHaulNet = (C.cost.grossInrPerKg ?? 0) - (C.cost.gailPayInrPerKg ?? 0);
  const casM = marginOf(I, { deliveryNetKg: casHaulNet, placeableShare: C.placeableShare });
  const steadyCr = row.annualMarginCr || 0;
  const lifeCr = (casYears * casM.annualMarginCr + pipeYears * steadyCr) / years;
  return {
    ...row,
    annualMarginCr: lifeCr,
    phasing: {
      ...row.phasing,
      cascadeYears: casYears,
      cascadePlaceableShare: C.placeableShare,
      cascadeAnnualMarginCr: casM.annualMarginCr,
      steadyAnnualMarginCr: steadyCr,
      lifeAverageAnnualMarginCr: lifeCr,
      summary: `Cascade years 1-${casYears}, then ${row.option}`,
    },
    label: `Cascade years 1-${casYears}, then ${row.option}`,
  };
}

/** Evaluate A/B/C options and pick the winner. */
export function evaluateRoutes(I = {}, { stations = null } = {}) {
  const list = stations || I.cascadeStations || I.estimates?.inputs?.cascadeStations
    || (I.analysis?.cascadeOutlets || []).map(o => ({
      name: o.name, operator: o.operator, ga: o.ga, lat: o.lat, lon: o.lon,
      type: o.type, straightKm: o.d, roadKm: o.roadKm,
      absorptionKgDay: o.absorptionKgDay, kgDay: o.kgDay,
    }));
  const cascadeOpts = { ...(I.cascadeOpts || {}), operatingDays: I.days || 330 };
  const A = I.analysis || {};
  const tapKm = fin(I.tapRoadKm) ? I.tapRoadKm : (fin(A.tapoff?.d) ? A.tapoff.d * 1.35 : null);
  const cgsKm = fin(A.cgs?.d) ? A.cgs.d : null;

  let options = [
    applyPhasing(I, pipelineRow(I, 'trunk', tapKm), list, cascadeOpts),
    applyPhasing(I, pipelineRow(I, 'cgd', cgsKm), list, cascadeOpts),
    cascadeRow(I, list, cascadeOpts),
    ...blendRows(I, list, 'trunk', tapKm, cascadeOpts).map(r => applyPhasing(I, r, list, cascadeOpts)),
    ...blendRows(I, list, 'cgd', cgsKm, cascadeOpts).map(r => applyPhasing(I, r, list, cascadeOpts)),
  ];

  const eligible = options.filter(o => o.eligible && fin(o.annualMarginCr));
  let chosen = null;
  if (eligible.length) {
    const best = Math.max(...eligible.map(o => o.annualMarginCr));
    const near = eligible.filter(o => o.annualMarginCr >= best * (1 - TIE_FRAC));
    const purePipe = near.find(o => o.mode === 'trunk' || o.mode === 'cgd');
    const anyPipe = near.find(o => o.mode === 'trunk' || o.mode === 'cgd' || o.mode === 'blend');
    chosen = purePipe || anyPipe || near.sort((a, b) => b.annualMarginCr - a.annualMarginCr)[0];
  } else {
    chosen = options.find(o => o.mode === 'cascade') || options[0] || null;
  }

  options = options.map(o => ({ ...o, chosen: !!(chosen && o.id === chosen.id) }));
  chosen = options.find(o => o.chosen) || null;

  const placeableShare = chosen?.placeableShare ?? 0;
  const dayKg = dayKgOf(I);
  const pipeShare = chosen && dayKg > 0 ? (chosen.kgDayPipeline || 0) / dayKg : 0;
  const casShare = chosen && dayKg > 0 ? (chosen.kgDayCascade || 0) / dayKg : 0;
  const offtakeCertainty = fin(chosen?.certainty)
    ? chosen.certainty
    : pipeShare * PIPELINE_CERTAINTY + casShare * CASCADE_CERTAINTY;
  let gate = 'green';
  if (placeableShare < 0.6) gate = 'red';
  else if (placeableShare < 1 - 1e-9) gate = 'amber';

  const casDetail = options.find(o => o.id === 'cascade')?._cascade || null;
  const runnerUp = runnerUpOf(options, chosen);
  const flipsIf = routeFlipsIf(I, { stations: list, cascadeOpts });

  return {
    version: '9.0.1',
    options: options.map(strip),
    chosen: strip(chosen),
    runnerUp,
    flipsIf,
    offtake: {
      placeableShare,
      certainty: offtakeCertainty,
      score25: 25 * offtakeCertainty,
      gate,
      pipelineCertainty: PIPELINE_CERTAINTY,
      cascadeCertainty: CASCADE_CERTAINTY,
      pipeShare,
      cascadeShare: casShare,
      note: 'Pipeline with confirmed entry point = 1.0; cascade share = 0.8 (station uptake not contracted). Score = 25 × Σ(share × certainty). Gate amber under 100% placeable, red under 60%.',
    },
    cascadeDetail: casDetail,
    priors: { pipeline: PIPELINE_PRIORS_90 },
  };
}

/** Second-best eligible route and ₹/kg margin gap vs chosen. */
export function runnerUpOf(options, chosen) {
  const eligible = (options || []).filter(o => o.eligible && fin(o.annualMarginCr) && !(chosen && o.id === chosen.id));
  if (!eligible.length || !chosen) return null;
  eligible.sort((a, b) => (b.annualMarginCr || 0) - (a.annualMarginCr || 0));
  const next = eligible[0];
  return {
    id: next.id,
    option: next.option,
    mode: next.mode,
    label: next.label,
    marginKg: next.marginKg,
    annualMarginCr: next.annualMarginCr,
    gapKg: fin(next.marginKg) && fin(chosen.marginKg) ? chosen.marginKg - next.marginKg : null,
  };
}

/**
 * Counterfactuals for Workings: which route wins if station uptake is 500 kg/day,
 * and if GAIL compression pay is ₹0/kg.
 */
export function routeFlipsIf(I = {}, { stations = null, cascadeOpts = {} } = {}) {
  const base = evaluateRoutesCore(I, { stations, cascadeOpts });
  const lowOpts = { ...cascadeOpts, ...(I.cascadeOpts || {}), kgPerStationDay: 500 };
  const lowUptake = evaluateRoutesCore({ ...I, cascadeOpts: lowOpts }, { stations, cascadeOpts: lowOpts });
  const zeroOpts = { ...cascadeOpts, ...(I.cascadeOpts || {}), compressionPayInrPerKg: 0 };
  const zeroPay = evaluateRoutesCore(
    { ...I, cascadeOpts: zeroOpts, pipelineCompressionPayKg: 0 },
    { stations, cascadeOpts: zeroOpts },
  );
  return [
    {
      if: 'station uptake 500 kg/day',
      wins: lowUptake.chosen?.option || lowUptake.chosen?.mode || null,
      mode: lowUptake.chosen?.mode || null,
      id: lowUptake.chosen?.id || null,
      marginKg: lowUptake.chosen?.marginKg ?? null,
      flips: !!(base.chosen && lowUptake.chosen && base.chosen.id !== lowUptake.chosen.id),
    },
    {
      if: 'GAIL compression pay ₹0/kg',
      wins: zeroPay.chosen?.option || zeroPay.chosen?.mode || null,
      mode: zeroPay.chosen?.mode || null,
      id: zeroPay.chosen?.id || null,
      marginKg: zeroPay.chosen?.marginKg ?? null,
      flips: !!(base.chosen && zeroPay.chosen && base.chosen.id !== zeroPay.chosen.id),
    },
  ];
}

/** Core chooser without flipsIf recursion. */
function evaluateRoutesCore(I = {}, { stations = null, cascadeOpts = {} } = {}) {
  const list = stations || I.cascadeStations || I.estimates?.inputs?.cascadeStations
    || (I.analysis?.cascadeOutlets || []).map(o => ({
      name: o.name, operator: o.operator, ga: o.ga, lat: o.lat, lon: o.lon,
      type: o.type, straightKm: o.d, roadKm: o.roadKm,
      absorptionKgDay: o.absorptionKgDay, kgDay: o.kgDay,
    }));
  const opts = { ...(I.cascadeOpts || {}), ...cascadeOpts, operatingDays: I.days || 330 };
  const A = I.analysis || {};
  const tapKm = fin(I.tapRoadKm) ? I.tapRoadKm : (fin(A.tapoff?.d) ? A.tapoff.d * 1.35 : null);
  const cgsKm = fin(A.cgs?.d) ? A.cgs.d : null;

  // Zero pipeline compression pay when asked (trunk/CGD gailPay).
  const Ipipe = fin(I.pipelineCompressionPayKg)
    ? { ...I, /* patched in pipelineRow via override on COMPRESSION — use delivery net tweak */ }
    : I;
  let options = [
    applyPhasing(Ipipe, pipelineRowPay(Ipipe, 'trunk', tapKm), list, opts),
    applyPhasing(Ipipe, pipelineRowPay(Ipipe, 'cgd', cgsKm), list, opts),
    cascadeRow(I, list, opts),
    ...blendRows(I, list, 'trunk', tapKm, opts).map(r => applyPhasing(I, r, list, opts)),
    ...blendRows(I, list, 'cgd', cgsKm, opts).map(r => applyPhasing(I, r, list, opts)),
  ];

  const eligible = options.filter(o => o.eligible && fin(o.annualMarginCr));
  let chosen = null;
  if (eligible.length) {
    const best = Math.max(...eligible.map(o => o.annualMarginCr));
    const near = eligible.filter(o => o.annualMarginCr >= best * (1 - TIE_FRAC));
    const purePipe = near.find(o => o.mode === 'trunk' || o.mode === 'cgd');
    const anyPipe = near.find(o => o.mode === 'trunk' || o.mode === 'cgd' || o.mode === 'blend');
    chosen = purePipe || anyPipe || near.sort((a, b) => b.annualMarginCr - a.annualMarginCr)[0];
  } else {
    chosen = options.find(o => o.mode === 'cascade') || options[0] || null;
  }
  options = options.map(o => ({ ...o, chosen: !!(chosen && o.id === chosen.id) }));
  chosen = options.find(o => o.chosen) || null;
  return { options, chosen };
}

function pipelineRowPay(I, target, straightKm) {
  const row = pipelineRow(I, target, straightKm);
  if (!row.eligible || !fin(I.pipelineCompressionPayKg)) return row;
  // Rebuild delivery net with overridden GAIL pay.
  const P = row._pipeline;
  if (!P) return row;
  const pay = +I.pipelineCompressionPayKg;
  const deliveryNet = (P.capitalRecoveryKg || 0) + (P.omKg || 0) - pay;
  const powerAdj = P.compressionEnergyKg - cascadeCompressionEnergyKg(I);
  const M = marginOf(I, { deliveryNetKg: deliveryNet, placeableShare: 1, powerAdjKg: powerAdj });
  return {
    ...row,
    netDeliveryKg: deliveryNet + P.compressionEnergyKg,
    annualMarginCr: M.annualMarginCr,
    marginKg: M.marginKg,
    costKg: M.costKg,
  };
}

/** Net all-in ₹/kg on the chosen route for the running-cost score. */
export function netAllInInrPerKg(I, plan) {
  const chosen = plan?.chosen;
  if (!chosen || !fin(chosen.marginKg)) {
    const E = I.economics || {};
    if (fin(E.costKg)) return E.costKg;
    return null;
  }
  return chosen.costKg ?? (priceKgOf(I) - chosen.marginKg);
}
