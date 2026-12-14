/**
 * Model 9.1 route engine — pipeline alone, cascade alone, and pipeline+cascade blends.
 * Winner = highest annual surplus (₹ cr/yr); tie within 2% → prefer an option with pipeline.
 * Money (economics) and score share delivery / compression / connection lines via route-costs.js.
 */

import { cascadeCompressionEnergyKg, PIPELINE_PRIORS_90 } from './pipeline.js';
import {
  dayKgOf, annualKgOf,
  pipelineCostLines, cascadeCostLines, blendCostLines,
} from './route-costs.js';
import { PRICE_SCHEMES, DEFAULT_PRICE_SCHEME } from '../config/model-config.js';

const fin = v => Number.isFinite(v);
export const TIE_FRAC = 0.02;
export const PIPELINE_CERTAINTY = 1.0;
export const CASCADE_CERTAINTY = 0.8;

function priceKgOf(I) {
  if (fin(I?.priceKg)) return I.priceKg;
  const scheme = PRICE_SCHEMES?.[I?.priceScheme || DEFAULT_PRICE_SCHEME] || PRICE_SCHEMES?.acp_gobardhan;
  return scheme ? (scheme.inrPerMmbtu || 0) * (scheme.mmbtuPerKg || 0.052) : 110;
}

/** Site cash lines excluding delivery (feed + power at cascade compression + capital + site works). */
function baseLines(I) {
  const E = I.economics || I.basisEconomics || {};
  let power = E.costs?.power ?? 14;
  // Normalise to cascade-compression basis so powerAdj on pipeline rows is correct
  // even when the attached economics() run used trunk/cgd kWh.
  const mode = I.routeCost?.mode || I.deliveryMode;
  if (mode && mode !== 'cascade') {
    const pipeComp = (() => {
      const kwh = PIPELINE_PRIORS_90.pipelineCompressionKwhKg.value;
      const pf = Math.max(0.7, +I.powerFactor || 0.95);
      const tariff = +I.tariff || 7.65;
      return kwh / pf * tariff;
    })();
    power = power - (pipeComp - cascadeCompressionEnergyKg(I));
  }
  return {
    feed: E.costs?.feedstock ?? 30,
    power,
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
  const { _cascade, _pipeline, costLines, eligible, ...rest } = row;
  return { ...rest, eligible: !!eligible };
}

function stationsOf(I, stations) {
  return stations || I.cascadeStations || I.estimates?.inputs?.cascadeStations
    || (I.analysis?.cascadeOutlets || []).map(o => ({
      name: o.name, operator: o.operator, ga: o.ga, lat: o.lat, lon: o.lon,
      type: o.type, straightKm: o.d, roadKm: o.roadKm,
      absorptionKgDay: o.absorptionKgDay, kgDay: o.kgDay,
    }));
}

function distancesOf(I) {
  const A = I.analysis || {};
  const tapKm = fin(I.tapRoadKm) ? I.tapRoadKm : (fin(A.tapoff?.d) ? A.tapoff.d * 1.35 : null);
  const cgsKm = fin(A.cgs?.d) ? A.cgs.d : null;
  return { tapKm, cgsKm };
}

function pipelineRow(I, target, straightKm) {
  const L = pipelineCostLines(I, target, straightKm);
  const P = L._pipeline;
  if (!L.eligible) {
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
      label: `${P.label} — no mapped entry within ${target === 'trunk' ? 20 : 40} km`,
      chosen: false,
      eligible: false,
      costLines: L,
      _pipeline: P,
    };
  }
  const M = marginOf(I, { deliveryNetKg: L.deliveryNetKg, placeableShare: 1, powerAdjKg: L.powerAdjKg });
  const ready = P.readyYear;
  return {
    id: target,
    option: P.label,
    mode: target,
    pipelineMode: target,
    kgDayPipeline: L.kgDayPipeline,
    kgDayCascade: 0,
    cascadeStations: 0,
    placeableShare: 1,
    netDeliveryKg: L.deliveryNetKg + L.compressionEnergyKg,
    grossDeliveryKg: L.deliveryGrossKg,
    annualMarginCr: M.annualMarginCr,
    marginKg: M.marginKg,
    costKg: M.costKg,
    capexCr: L.connectionCapexCr,
    certainty: PIPELINE_CERTAINTY,
    phasing: ready > 1 ? { readyYear: ready, cascadeYears: ready - 1 } : null,
    label: ready > 1
      ? `Cascade years 1-${ready - 1}, then ${target === 'cgd' ? 'CGD' : 'Trunk'}`
      : (target === 'cgd' ? 'CGD' : 'Trunk'),
    chosen: false,
    eligible: true,
    costLines: L,
    _pipeline: P,
  };
}

function cascadeRow(I, stations, cascadeOpts) {
  const L = cascadeCostLines(I, stations, { cascadeOpts });
  const C = L._cascade;
  const M = L.eligible
    ? marginOf(I, { deliveryNetKg: L.deliveryNetKg, placeableShare: 1 })
    : { annualMarginCr: null, marginKg: null, costKg: null };
  return {
    id: 'cascade',
    option: 'Cascade only',
    mode: 'cascade',
    pipelineMode: null,
    kgDayPipeline: 0,
    kgDayCascade: L.kgDayCascade,
    cascadeStations: L.cascadeStations,
    placeableShare: L.placeableShare,
    netDeliveryKg: L.deliveryNetKg,
    grossDeliveryKg: L.deliveryGrossKg,
    annualMarginCr: M.annualMarginCr,
    marginKg: M.marginKg,
    costKg: M.costKg,
    capexCr: L.connectionCapexCr,
    certainty: CASCADE_CERTAINTY * (L.placeableShare || 0),
    phasing: null,
    label: L.eligible
      ? `Cascade (${C.alloc.stationsUsed} stations)`
      : `Cascade (${Math.round((L.placeableShare || 0) * 100)}% placeable — needs pipeline or more stations)`,
    chosen: false,
    eligible: L.eligible,
    costLines: L,
    _cascade: C,
  };
}

function blendRows(I, stations, target, straightKm, cascadeOpts) {
  const reach = target === 'trunk' ? 20 : 40;
  if (!(fin(straightKm) && straightKm > 0 && straightKm <= reach)) return [];
  const probe = cascadeCostLines(I, stations, { stationLimit: null, cascadeOpts: { ...cascadeOpts, /* probe count */ } });
  // Use logistics station count within 100 km.
  const n = probe._cascade?.stationsWithin100 || 0;
  if (!(n > 0)) return [];
  const P0 = pipelineCostLines(I, target, straightKm)._pipeline;
  const ready = P0?.readyYear || 1;
  const rows = [];
  for (let k = 1; k <= n; k++) {
    const L = blendCostLines(I, stations, target, straightKm, k, cascadeOpts);
    if (!L._pipeline) continue;
    const M = marginOf(I, {
      deliveryNetKg: L.deliveryNetKg,
      placeableShare: L.placeableShare,
      powerAdjKg: L.powerAdjKg || 0,
    });
    rows.push({
      id: L.id,
      option: `Blend ${L._pipeline.label} + ${k}-station cascade`,
      mode: 'blend',
      pipelineMode: target,
      kgDayPipeline: L.kgDayPipeline,
      kgDayCascade: L.kgDayCascade,
      cascadeStations: k,
      placeableShare: L.placeableShare,
      netDeliveryKg: L.deliveryNetKg,
      grossDeliveryKg: L.deliveryGrossKg,
      annualMarginCr: M.annualMarginCr,
      marginKg: M.marginKg,
      costKg: M.costKg,
      capexCr: L.connectionCapexCr,
      certainty: (dayKgOf(I) > 0
        ? (L.kgDayPipeline / dayKgOf(I)) * PIPELINE_CERTAINTY + (L.kgDayCascade / dayKgOf(I)) * CASCADE_CERTAINTY
        : 0),
      phasing: ready > 1 ? { readyYear: ready, cascadeYears: ready - 1 } : null,
      label: ready > 1
        ? `Cascade years 1-${ready - 1}, then ${target === 'cgd' ? 'CGD' : 'Trunk'} + cascade (${k} stations)`
        : `${target === 'cgd' ? 'CGD' : 'Trunk'} + cascade (${k} stations)`,
      chosen: false,
      eligible: L.eligible,
      costLines: L,
      _cascade: L._cascade,
      _pipeline: L._pipeline,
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
  const L = cascadeCostLines(I, stations, { cascadeOpts });
  const casM = marginOf(I, { deliveryNetKg: L.deliveryNetKg, placeableShare: L.placeableShare });
  const steadyCr = row.annualMarginCr || 0;
  const lifeCr = (casYears * casM.annualMarginCr + pipeYears * steadyCr) / years;
  return {
    ...row,
    annualMarginCr: lifeCr,
    phasing: {
      ...row.phasing,
      cascadeYears: casYears,
      cascadePlaceableShare: L.placeableShare,
      cascadeAnnualMarginCr: casM.annualMarginCr,
      steadyAnnualMarginCr: steadyCr,
      lifeAverageAnnualMarginCr: lifeCr,
      summary: `Cascade years 1-${casYears}, then ${row.option}`,
    },
    label: `Cascade years 1-${casYears}, then ${row.option}`,
  };
}

function pickChosen(options) {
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
  return chosen;
}

/** Resolve I.route ('best' or route id) against plan options. */
export function resolveRouteId(routeSel, plan) {
  const sel = routeSel == null || routeSel === '' ? 'best' : String(routeSel);
  if (sel === 'best') return plan?.chosen?.id || null;
  const hit = (plan?.options || []).find(o => o.id === sel);
  return hit ? hit.id : (plan?.chosen?.id || null);
}

/** Evaluate A/B/C options and pick the winner. */
export function evaluateRoutes(I = {}, { stations = null } = {}) {
  const list = stationsOf(I, stations);
  const cascadeOpts = { ...(I.cascadeOpts || {}), operatingDays: I.days || 330 };
  const { tapKm, cgsKm } = distancesOf(I);

  let options = [
    applyPhasing(I, pipelineRow(I, 'trunk', tapKm), list, cascadeOpts),
    applyPhasing(I, pipelineRow(I, 'cgd', cgsKm), list, cascadeOpts),
    cascadeRow(I, list, cascadeOpts),
    ...blendRows(I, list, 'trunk', tapKm, cascadeOpts).map(r => applyPhasing(I, r, list, cascadeOpts)),
    ...blendRows(I, list, 'cgd', cgsKm, cascadeOpts).map(r => applyPhasing(I, r, list, cascadeOpts)),
  ];

  let chosen = pickChosen(options);
  // Honour explicit I.route when it names an eligible option.
  if (I.route && I.route !== 'best') {
    const forced = options.find(o => o.id === I.route && o.eligible && fin(o.annualMarginCr));
    if (forced) chosen = forced;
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
    version: '9.3.1',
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
  const list = stationsOf(I, stations);
  const opts = { ...(I.cascadeOpts || {}), ...cascadeOpts, operatingDays: I.days || 330 };
  const { tapKm, cgsKm } = distancesOf(I);

  const Ipipe = I;
  let options = [
    applyPhasing(Ipipe, pipelineRowPay(Ipipe, 'trunk', tapKm), list, opts),
    applyPhasing(Ipipe, pipelineRowPay(Ipipe, 'cgd', cgsKm), list, opts),
    cascadeRow(I, list, opts),
    ...blendRows(I, list, 'trunk', tapKm, opts).map(r => applyPhasing(I, r, list, opts)),
    ...blendRows(I, list, 'cgd', cgsKm, opts).map(r => applyPhasing(I, r, list, opts)),
  ];

  let chosen = pickChosen(options);
  options = options.map(o => ({ ...o, chosen: !!(chosen && o.id === chosen.id) }));
  chosen = options.find(o => o.chosen) || null;
  return { options, chosen };
}

function pipelineRowPay(I, target, straightKm) {
  const row = pipelineRow(I, target, straightKm);
  if (!row.eligible || !fin(I.pipelineCompressionPayKg)) return row;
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
