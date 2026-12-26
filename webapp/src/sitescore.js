/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
// Three separate outputs:
//   A. strategic site score (weighted parts; cost & margin uses the site's cheapest available route),
//   B. evidence completeness and confidence,
//   C. critical constraints and commercial viability.
// GA residual enters only through the GAIL offtake credit on CGD and cascade routes (gailRoute).
import { PROCUREMENT_WEIGHTS } from './procurement.js';
import { FLOOD_GATE, DOWNSIDE_TEXT, DISPOSAL_INR_T, ECONOMICS_SCALE, GAIL_OFFTAKE, ROUTE_PORTFOLIO, HABITATION_SETBACK, FLOOD_MITIGATION, SITE_SCORE_WEIGHTS, SITE_SCORE_SCALES, LAND_USE_GATE } from './config/model-config.js';
import { MODEL_85_VERSION, activeModelVersion, normaliseRouteWeights, ROUTE_MODES } from './config/scoring-mode.js';
import { setbackGate } from './habitation.js';
import { featureStatus, normaliseInjectionStatus } from './injection-status.js';
import { scaleByPercentiles, assessmentField, locationCostScale, tpdScaleBand } from './assessment-field.js';
import { siteWorksInrPerKg, fomCreditInrPerKg, locationCostFields } from './location-cost.js';
import { landUseGate, roadAccessGate, autoFloodPlatform, nearestAllWeatherKm } from './site-gates.js';
import { REGIONAL_NAPIER_COVERAGE, regionalCascadeKm, decisiveMissing, cantDecideVerdict } from './missing-data.js';
import { scoreBand } from './ui/score-band.js';
import { attachScoreLedger } from './score-ledger.js';
export { featureStatus, normaliseInjectionStatus } from './injection-status.js';
export { landUseGate, roadAccessGate, autoFloodPlatform, nearestAllWeatherKm } from './site-gates.js';
export { buildScoreLedger, factorStatus, attachScoreLedger } from './score-ledger.js';
export const SITE_WEIGHTS = {
  economics: SITE_SCORE_WEIGHTS.economics ?? 30,
  offtake: SITE_SCORE_WEIGHTS.offtake ?? 25,
  feedstock: SITE_SCORE_WEIGHTS.feedstock ?? 25,
  water: SITE_SCORE_WEIGHTS.water ?? 12,
  power: SITE_SCORE_WEIGHTS.power ?? 8,
};
// Manual mode without automatic estimates has no route economics.
export const LEGACY_WEIGHTS = { offtake: 35, feedstock: 35, water: 20, power: 10 };
export const PART_NAMES = { economics: 'Running cost', offtake: 'Gas offtake', feedstock: 'Feedstock & land', water: 'Plant water', power: 'Power access' };
export const ROUTE_NAMES = { cascade: 'Cascade', cgd: 'CGD network (DC unit)', trunk: 'Trunk pipeline', interim: 'Interim cascade then pipeline', portfolio: 'Route portfolio', blend: 'Pipeline + cascade blend' };
export const SCORE_MODEL_VERSION = 'screening-9.3.1';
export { MODEL_85_VERSION, activeModelVersion, SITE_SCORE_SCALES, SITE_SCORE_WEIGHTS };
export const RESIDUE_FULL = 0.5;
export const TIERS = [[70, 'Promising screening candidate'], [45, 'Compare and investigate'], [0, 'Weak screening candidate']];
const clamp = (v, l = 0, h = 1) => Math.max(l, Math.min(h, v));
const lin = (x, good, bad) => Math.max(0, Math.min(1, (bad - x) / (bad - good)));
export const catWhere = c => c.from_district ? `${c.district} district assessment` : `${c.unit} mandal`;
export const normCategory = c => { const v = String(c || '').toLowerCase().trim().replace(/\s+/g, '-'); return ['safe', 'semi-critical', 'critical', 'over-exploited', 'saline'].includes(v) ? v : null; };
export function nearestGW(gw, maxKm = 50) {
  return (gw?.stations || []).filter(s => s.latest && !s.qc && s.d <= maxKm && (s.age_days ?? 999) <= 240)
    .sort((a, b) => (a.d + a.age_days / 15) - (b.d + b.age_days / 15))[0] || null;
}
export const dryDepth = s => {
  if (!s) return null;
  if (s.deepest && (s.monthly?.length ?? 0) >= 6 && Number.isFinite(s.latest?.depth) && Number.isFinite(s.deepest.depth)) {
    return Math.max(s.latest.depth, s.deepest.depth);
  }
  return s.dry_est ?? s.latest?.depth ?? null;
};
export function cleanAI(si) {
  if (!si || typeof si !== 'object') return null;
  return { groundwater_category: normCategory(si.groundwater_category), competing_cash_crops: ['low', 'medium', 'high'].includes(si.competing_cash_crops) ? si.competing_cash_crops : null,
    lease_rate_inr_per_acre_yr: +si.lease_rate_inr_per_acre_yr > 0 ? +si.lease_rate_inr_per_acre_yr : null, source: /^https?:\/\//.test(si.source || '') ? si.source : '' };
}
export const tierOf = score => Number.isFinite(score) ? TIERS.find(([t]) => score >= t)[1] : null;

// Composite of factors; unresolved factors use a 0.5 midpoint and a 0–1 band
// unless omitMidpoint (Model 9.0 power unknown — never a neutral 50).
// Factors marked dropped (flat p10=p90 calibration) are excluded and weights renormalised.
function composite(factors, spread = 0.1) {
  const active = factors.filter(f => !f.dropped && f.weight > 0);
  const mid = active.filter(f => !(f.omitMidpoint && f.known === false));
  const wSum = active.reduce((s, f) => s + f.weight, 0) || 100;
  const midSum = mid.reduce((s, f) => s + f.weight, 0) || wSum;
  const share = (f, sum = wSum) => f.weight / sum;
  const midVal = mid.length
    ? mid.reduce((s, f) => s + share(f, midSum) * (f.known === false ? 0.5 : f.value), 0)
    : null;
  const side = k => active.reduce((s, f) => s + share(f) * (
    f.known === false ? k
      : fin(k ? f.high : f.low) ? clamp(k ? f.high : f.low)
        : clamp(f.value + (k ? spread : -spread))
  ), 0);
  const only = k => active.reduce((s, f) => s + share(f) * (f.known === false ? k : f.value), 0);
  return {
    v: midVal == null ? null : clamp(midVal),
    low: clamp(side(0)), high: clamp(side(1)), ulow: clamp(only(0)), uhigh: clamp(only(1)),
    unresolvedWeight: active.filter(f => f.known === false).reduce((s, f) => s + f.weight * 100 / wSum, 0),
    omitMidpoint: midVal == null,
    dropped: factors.filter(f => f.dropped).map(f => f.label),
  };
}

const rs = v => `${v < 0 ? '−' : ''}₹${Math.abs(v).toFixed(2)}`;
const fin = Number.isFinite;

/** Route the strategic score is based on: Model 9.1 route-engine winner (highest annual surplus;
 * tie within 2% → pipeline); I.route can force a route id; confirmed offtake still overrides; custom routeWeights keep the what-if portfolio. */
export function strategicRoute(I) {
  const routes = (I.routes || []).filter(r => fin(r.marginKg));
  const selected = routes.find(r => r.mode === I.deliveryMode);
  if (I.evidence?.offtake && selected) return { best: selected, routes, basis: 'confirmed delivery route' };
  const top = routes.filter(r => r.mode !== 'interim').reduce((b, r) => !b || r.marginKg > b.marginKg ? r : b, null);
  const customWeights = !!(I.routeWeights && Object.values(I.routeWeights).some(v => +v > 0));
  // What-if portfolio weights still override the automatic route-engine pick.
  if (portfolioOn(I) && customWeights) {
    const P = routePortfolio(I, { routes: routes.filter(r => r.mode !== 'interim') }, offtakeCfg(I));
    if (P) return { best: P.route, routes, highestMargin: top, portfolio: P, routePlan: I.routePlan || null, basis: portfolioBasis(P) };
  }
  const plan = I.routePlan;
  if (plan?.chosen && fin(plan.chosen.marginKg)) {
    const c = plan.chosen;
    // Blends report the pipeline leg as the score-basis mode for delivery-path chips; keep blend on the option id.
    const mode = c.mode === 'blend' ? (c.pipelineMode || 'blend') : c.mode;
    // Running-cost score uses feed+delivery+power+capital+site (not full economics.costKg,
    // which also has labour/water/other and sits outside the net-all-in calibration band).
    const feedKg = I.economics?.costs?.feedstock;
    const powerKg = I.economics?.costs?.power;
    const capitalKg = I.economics?.costs?.capital;
    const deliveryKg = I.economics?.costs?.delivery ?? c.netDeliveryKg;
    const best = {
      mode,
      marginKg: I.economics?.marginKg ?? c.marginKg,
      downsideMargin: I.economics?.downsideMargin ?? I.economics?.downside?.badYear?.marginKg ?? c.marginKg,
      costKg: c.costKg ?? (fin(I.priceKg) && fin(c.marginKg) ? I.priceKg - c.marginKg : null),
      deliveryKg,
      deliveryGrossKg: c.grossDeliveryKg,
      feedKg,
      powerKg,
      capitalKg,
      leadMonths: c.phasing?.readyYear > 1 ? (c.phasing.readyYear - 1) * 12 : 0,
      distanceKm: null,
      worksCr: c.capexCr,
      annualMarginCr: c.annualMarginCr,
      routeOptionId: c.id,
      placeableShare: c.placeableShare,
      label: c.label,
      moneyMarginKg: I.economics?.marginKg ?? null,
    };
    return {
      best,
      routes,
      highestMargin: top,
      routePlan: plan,
      basis: `Model 9.1 route engine: ${c.label || c.option} (highest annual surplus ₹${(c.annualMarginCr ?? 0).toFixed(2)} cr/yr)`,
    };
  }
  const forever = { routes: routes.filter(r => r.mode !== 'interim' && !(fin(r.distanceKm) && r.distanceKm > 150)) };
  const g = forever.routes.length ? gailRoute(I, forever, offtakeCfg(I)) : null, pick = g && forever.routes.find(r => r.mode === g.mode);
  if (pick) return { best: pick, routes: forever.routes, highestMargin: top, basis: `GAIL route preference (trunk, then CGD, then cascade): ${ROUTE_NAMES[pick.mode] || pick.mode}${g.qualified ? '' : ', none qualifies so the last in the order'}` };
  if (top) return { best: top, routes: forever.routes, highestMargin: top, basis: 'highest base margin of the three routes' };
  const C = I.economics;
  if (C && fin(C.marginKg)) return { best: { mode: I.deliveryMode || 'cascade', marginKg: C.marginKg, downsideMargin: C.downsideMargin, costKg: C.costKg, deliveryKg: I.deliveryCostKg, feedKg: C.costs?.feedstock, powerKg: C.costs?.power, capitalKg: C.costs?.capital, leadMonths: I.pipelineLeadMonths }, routes: [], basis: 'selected route only' };
  return { best: null, routes: [], basis: 'economics unavailable' };
}

/** GAIL offtake config: residual capacity does not cap route credit; capacity is a separate 8.5 factor. */
export function offtakeCfg(I, G = GAIL_OFFTAKE) {
  void I;
  return { ...G, capByGaResidual: G.capByGaResidual81 || [], reachKm: G.reachKm };
}

export { ECONOMICS_SCALE };
/** Model 9.0 Running cost (30 pts): single net all-in ₹/kg on the chosen route
 * (delivery net of GAIL + power incl. route compression + feedstock + capital + site works).
 * Separate distance and power ₹/kg factors deleted. */
export function economicsFactors(I, R = strategicRoute(I)) {
  const r = R.best, route = r ? (r.label || ROUTE_NAMES[r.mode] || r.mode) : '';
  const Sc = SITE_SCORE_SCALES;
  const tpd = I.tpd || 15;
  const bandName = tpdScaleBand(tpd);
  const floodReview = (I.flood && floodGate(I.flood, I.evidence?.flood, FLOOD_GATE, { mitigation: I.floodMitigation === true, inputs: I }).status === 'review');
  const works = siteWorksInrPerKg(I, { roadAccessKm: I.roadAccessKm, floodReview });
  const feed = r?.feedKg ?? I.economics?.costs?.feedstock;
  const power = r?.powerKg ?? I.economics?.costs?.power;
  const capital = r?.capitalKg ?? I.economics?.costs?.capital;
  const deliveryNet = fin(r?.deliveryKg) ? r.deliveryKg
    : (fin(r?.deliveryGrossKg) && fin(r?.creditKg) ? r.deliveryGrossKg - r.creditKg : r?.deliveryGrossKg);
  // Route-engine costKg is the calibrated net-all-in (feed+power±adj+delivery+capital+site).
  // Full economics.costKg includes labour/water/other and is money-only — do not use it here.
  const composed = [feed, deliveryNet, power, capital, works.inrPerKg].every(fin)
    ? feed + deliveryNet + power + capital + works.inrPerKg
    : null;
  const allIn = fin(r?.costKg) ? r.costKg : (fin(composed) ? composed : null);
  const band = locationCostScale(Sc, 'netAllInInrPerKg', tpd) || Sc.netAllInInrPerKg;
  let factor;
  if (band && (band.flat || (fin(band.p10) && fin(band.p90) && band.p10 === band.p90))) {
    factor = {
      label: 'Net all-in ₹/kg', weight: 100, value: null, known: false, dropped: true,
      basis: `Dropped: calibration p10 = p90 = ₹${band.p10}/kg.`,
    };
  } else if (fin(allIn) && band && fin(band.p10) && fin(band.p90)) {
    const s = scaleByPercentiles(allIn, band.p10, band.p90, { invert: false, minSpan: Sc.minSpan?.netAllInInrPerKg || 0 });
    factor = {
      label: 'Net all-in ₹/kg', weight: 100, value: s.value, known: s.known !== false,
      measured: Math.round(allIn * 100) / 100, unit: '₹/kg', status: 'Estimate',
      basis: `${route}: net all-in ${rs(allIn)}/kg (delivery net of GAIL + power + feedstock + capital + site works). TPD band ${bandName}: p10 ₹${band.p10}/kg → 100, p90 ₹${band.p90}/kg → 0.`,
    };
  } else {
    factor = { label: 'Net all-in ₹/kg', weight: 100, value: 0.5, known: false, basis: 'Net all-in unresolved — 0.5 midpoint.' };
  }
  const fields = locationCostFields(I, works, r);
  fields.netAllInKg = assessmentField({
    value: allIn, unit: 'INR/kg CBG',
    source: 'Model 9.0 net all-in on chosen route', step: 'estimate', fetchedAt: new Date().toISOString(),
  });
  const factors = [factor];
  factors._fields = fields;
  factors._works = works;
  factors._tpdBand = bandName;
  factors._allIn = allIn;
  factors._dropped = factors.filter(f => f.dropped).map(f => f.label);
  return factors;
}

/** Trunk feasibility: TPD > trunkStandaloneMinTpd is standalone; ≤ needs a cluster partner at the same IP. */
export function trunkFeasibility(I, G = GAIL_OFFTAKE) {
  const A = I.analysis || {}, min = G.trunkStandaloneMinTpd ?? 10, tpd = I.tpd || 0;
  const TC = A.tapCluster, partners = TC?.plants || 0, partnerTpd = TC?.tpd || 0;
  const combined = partnerTpd + tpd;
  if (tpd > min) {
    const ipId = A.tapoff?.f?.properties?.id, capMap = G.injectionPointCapacityTpd || {}, cap = ipId != null ? capMap[ipId] : null;
    const assigned = tpd + partnerTpd;
    let capacityFlag = null;
    if (fin(cap) && assigned > cap) capacityFlag = `IP capacity ${cap} TPD is below assigned ${assigned} TPD (material constraint)`;
    else if (!fin(cap)) capacityFlag = 'IP capacity unconfirmed';
    return { ok: true, mode: 'standalone', partners, combined, capacityFlag, text: `Standalone trunk (≥ ${min + 0.001} TPD): no cluster partner required.` };
  }
  if (partners >= 1) {
    return { ok: true, mode: 'cluster', partners, combined, capacityFlag: null, text: `Cluster trunk: ${partners + 1} plants, ${Math.round(combined)} TPD at the injection point${combined >= 20 ? '' : ' (preferably ≥ 20 TPD combined)'}.` };
  }
  return { ok: false, mode: 'needs_cluster_partner', partners: 0, combined: tpd, capacityFlag: null, text: 'Needs cluster partner: TPD ≤ 10 requires ≥ 2 plants at the same injection point.' };
}

/** A route is feasible when its listed point is within reach and its base margin is positive. Trunk also needs standalone TPD or a cluster partner. */
export function routeUsable(I, R, G, mode) {
  const A = I.analysis || {}, dist = { trunk: A.tapoff?.d, cgd: A.cgs?.d }, r = (R.routes || []).find(x => x.mode === mode), reach = G.reachKm[mode];
  const inReach = reach == null || (fin(dist[mode]) && dist[mode] <= reach);
  const marginOk = !R.routes?.length || (r && r.marginKg > 0);
  if (!inReach || !marginOk) return false;
  if (mode === 'trunk') return trunkFeasibility(I, G).ok;
  return true;
}

/** Values every feasible delivery route together. A confirmed delivery route still overrides it. */
export const portfolioOn = I => !(I.evidence?.offtake && (I.routes || []).some(r => r.mode === I.deliveryMode));

/** Route portfolio. Nobody publishes the probability that GAIL or the CGD entity assigns a plant to trunk injection,
 * a CGD DC unit or cascade to a station, so each feasible route gets the user's relative weight (equal by default).
 * Base economics and the GAIL offtake credit are the weighted mean over the feasible routes; the downside margin is the worst of them.
 * When no weighted route is feasible the feasible routes share equally; when none is feasible the last GAIL preference is used. */
export function routePortfolio(I, R, G = offtakeCfg(I)) {
  const routes = (R.routes || []).filter(r => fin(r.marginKg));
  if (!routes.length) return null;
  const Rf = { routes }, A = I.analysis || {}, dist = { trunk: A.tapoff?.d, cgd: A.cgs?.d }, byMode = Object.fromEntries(routes.map(r => [r.mode, r]));
  const shares = normaliseRouteWeights(I.routeWeights ?? ROUTE_PORTFOLIO.weights);
  const feasible = ROUTE_MODES.filter(m => byMode[m] && routeUsable(I, Rf, G, m));
  let members = feasible.filter(m => shares[m] > 0), basis = 'weights';
  if (!members.length && feasible.length) { members = feasible; basis = 'equal'; }
  if (!members.length) { members = [G.routePreference[G.routePreference.length - 1]].filter(m => byMode[m]); basis = 'none'; }
  if (!members.length) return null;
  const raw = m => basis === 'weights' ? shares[m] : 1, total = members.reduce((s, m) => s + raw(m), 0), w = m => raw(m) / total;
  const mean = k => members.reduce((s, m) => s + w(m) * (fin(byMode[m][k]) ? byMode[m][k] : 0), 0);
  const margins = members.map(m => byMode[m].marginKg), downs = members.map(m => byMode[m].downsideMargin).filter(fin);
  const route = {
    mode: 'portfolio', marginKg: mean('marginKg'), downsideMargin: downs.length ? Math.min(...downs) : null, costKg: mean('costKg'), deliveryKg: mean('deliveryKg'), deliveryGrossKg: mean('deliveryGrossKg'),
    feedKg: mean('feedKg'), powerKg: mean('powerKg'), capitalKg: mean('capitalKg'), creditKg: mean('creditKg'), stateCreditKg: mean('stateCreditKg'),
    leadMonths: mean('leadMonths'), distanceKm: null, worksCr: mean('worksCr'), spread: [Math.min(...margins), Math.max(...margins)],
    members: members.map(m => ({ mode: m, weight: w(m), marginKg: byMode[m].marginKg, downsideMargin: byMode[m].downsideMargin, leadMonths: byMode[m].leadMonths })),
  };
  const capped = G.capByGaResidual, ga = members.some(m => capped.includes(m)) ? gaCapacity(I) : null;
  const credits = members.map(m => ({ mode: m, weight: w(m), credit: !capped.includes(m) ? G.credit[m] : ga.residualTpd == null ? null : G.credit[m] * clamp(ga.residualTpd / ga.requestTpd) }));
  const credit = credits.some(c => c.credit == null) ? null : credits.reduce((s, c) => s + c.weight * c.credit, 0);
  const timing = members.reduce((s, m) => s + w(m) * (m === 'cascade' ? 0.9 : clamp(1 - ((byMode[m].leadMonths || I.pipelineLeadMonths || 12) - 6) / 24)), 0);
  const km = members.map(m => dist[m]).filter(fin);
  const gail = { mode: 'portfolio', credit, ga, distanceKm: km.length ? Math.min(...km) : null, leadMonths: route.leadMonths, qualified: feasible.length > 0, portfolio: { members: credits, shares, basis, timing, feasible } };
  return { route, gail, members: route.members, feasible, shares, basis };
}

const portfolioBasis = P => `Route portfolio, because no probability is published for which route GAIL or the CGD entity assigns: ${P.members.map(m => `${ROUTE_NAMES[m.mode]} ${Math.round(m.weight * 100)}%`).join(', ')}${P.basis === 'equal' ? ' (no weighted route is feasible here, so the feasible routes share equally)' : P.basis === 'none' ? ' (no route is feasible, so the last GAIL preference is shown)' : ''}. Base margin is the weighted mean (${P.route.spread[0] === P.route.spread[1] ? 'one route' : `${rs(P.route.spread[0])} to ${rs(P.route.spread[1])}/kg across routes`}); the downside margin is the worst feasible route`;

/** GAIL offtake route: the first route in the preference order that is within reach and has a positive base margin;
 * the last route in the order when none qualifies. */
export function gailRoute(I, R = strategicRoute(I), G = offtakeCfg(I)) {
  if (portfolioOn(I) && I.routeWeights) { const P = routePortfolio(I, R, G); if (P) return P.gail; }
  const A = I.analysis || {}, dist = { trunk: A.tapoff?.d, cgd: A.cgs?.d }, byMode = Object.fromEntries((R.routes || []).map(r => [r.mode, r]));
  const usable = mode => routeUsable(I, R, G, mode);
  const mode = G.routePreference.find(usable) || G.routePreference[G.routePreference.length - 1];
  const ga = G.capByGaResidual.includes(mode) ? gaCapacity(I) : null;
  const credit = !ga ? G.credit[mode] : ga.residualTpd == null ? null : G.credit[mode] * clamp(ga.residualTpd / ga.requestTpd);
  return { mode, credit, ga, distanceKm: dist[mode] ?? null, leadMonths: byMode[mode]?.leadMonths ?? null, qualified: usable(mode) };
}

/** Residual intake across the primary and adjacent GAs (one firm request may span several GAs). Null when none is known. */
export function gaCapacity(I) {
  const A = I.analysis || {}, opts = A.gaOptions || (A.ga ? [{ ...A.ga, own: true }] : []);
  const known = opts.map(g => ({ code: g.code ?? g.id, name: g.name, own: !!g.own, tpd: g.residual_tpd ?? g.residual })).filter(g => fin(g.tpd));
  return { requestTpd: I.tpd || 0, gas: known, residualTpd: known.length ? known.reduce((s, g) => s + Math.max(0, g.tpd), 0) : null };
}

/** Model 9.0 offtake (25 pts): certainty of selling all output.
 * Pipeline with confirmed entry = 1.0; cascade share = 0.8. Score = 25 × Σ(share × certainty). */
export function offtakeFactors(I, R = strategicRoute(I)) {
  const plan = I.routePlan || R.routePlan;
  const O = plan?.offtake;
  if (O && fin(O.certainty)) {
    const pipe = fin(O.pipeShare) ? O.pipeShare : null;
    const cas = fin(O.cascadeShare) ? O.cascadeShare : null;
    const measuredText = fin(pipe) && fin(cas)
      ? `${Math.round(O.certainty * 100) / 100} (pipe ${Math.round(pipe * 100)}% × 1.0 + cascade ${Math.round(cas * 100)}% × 0.8)`
      : null;
    return [{
      label: 'Offtake certainty',
      weight: 100,
      value: clamp(O.certainty),
      known: true,
      measured: Math.round(O.certainty * 100) / 100,
      measuredText,
      status: 'Estimate',
      basis: `${O.note} Placeable ${Math.round((O.placeableShare || 0) * 100)}% · gate ${O.gate}. Chosen: ${plan.chosen?.label || plan.chosen?.option || '—'}.`,
      gate: O.gate,
      placeableShare: O.placeableShare,
      score25: O.score25,
    }];
  }
  // Fallback when route plan is not attached yet (legacy / unit tests).
  const A = I.analysis || {};
  const tap = A.tapoff?.d, cgs = A.cgs?.d;
  const cfg = offtakeCfg(I);
  const tapRoad = fin(I.tapRoadKm) ? I.tapRoadKm : (fin(tap) ? tap * 1.35 : null);
  const trunkOk = fin(tapRoad) && tapRoad <= (cfg.reachKm?.trunk ?? 20) && trunkFeasibility(I, cfg).ok;
  const cgdOk = fin(cgs) && cgs <= (cfg.reachKm?.cgd ?? 40);
  const casPlan = I.estimates?.inputs?.cascadePlan;
  const pipeShare = trunkOk || cgdOk ? 1 : 0;
  const casShare = pipeShare > 0 ? 0
    : (casPlan && fin(casPlan.shortfallPct) ? clamp(1 - casPlan.shortfallPct / 100)
      : (R.best?.mode === 'cascade' ? 1 : 0));
  const certainty = pipeShare * 1.0 + casShare * 0.8;
  return [{
    label: 'Offtake certainty',
    weight: 100,
    value: clamp(certainty),
    known: pipeShare > 0 || casShare > 0,
    basis: `Fallback certainty: pipeline share ${Math.round(pipeShare * 100)}% × 1.0 + cascade share ${Math.round(casShare * 100)}% × 0.8.`,
  }];
}

/** Prompt C feedstock factors (25 pts): sign-up 15% (10 km), farmer economics 25%, haul/water/competition/LFOM 15% each. */
export function feedstockFactors85(I, P, F, X, otherFeed = []) {
  const W = SITE_SCORE_WEIGHTS.feedstock_factors || {
    signUpShare: 15, farmerEconomics: 25, haulKm: 15, waterAssured: 15, competition: 15, liquidManure: 15,
  };
  const Sc = SITE_SCORE_SCALES;
  const signScale = Sc.signUpShare || { good: 0.10, bad: 0.25 };
  const haulScale = Sc.haulRoadKm || { good: 8, bad: 30 };
  const compScale = Sc.competitionShare || { good: 0, bad: 0.5 };
  const waterScale = Sc.waterAssured || { good: 1, bad: 0.3 };
  const napierW = F.napierFraction > 0 ? 1 : 0;
  const G = X.napierGrid?.scoreInputs || {};
  const gridOn = G.gridLoaded === true && fin(G.signUpShare);

  // Sign-up: Prompt C uses 10 km ring when grid loaded. No grid + no coverage → unknown (blocks Strong).
  const landRaw = I.landDataStep ?? X.coverage?.land;
  const landStep = landRaw === true ? 'live' : landRaw === false ? 'estimate' : landRaw;
  const landEstimated = landStep === 'estimate' || landStep === 'unavailable' || landStep == null;
  let signUpShare = fin(G.signUpShare10) ? G.signUpShare10 : (fin(G.signUpShare) ? G.signUpShare : null);
  let signStep = gridOn ? 'live' : null;
  let signScore;
  let signUnknown = false;
  if (gridOn) {
    signScore = lin(signUpShare, signScale.good, signScale.bad);
  } else if (!landEstimated && fin(P.coverage)) {
    signUpShare = P.coverage > 0 ? 1.25 / P.coverage : 1;
    signScore = lin(signUpShare, signScale.good, signScale.bad);
    signStep = landStep || 'live';
  } else {
    signUpShare = null;
    signScore = null;
    signUnknown = true;
    signStep = 'unavailable';
  }

  const haulKm = fin(G.averageHaulKm) ? G.averageHaulKm : (fin(P.averageRoadKm) ? P.averageRoadKm : null);
  const regionalHaul = { value: 18, low: 12, high: 28 };
  const haulScore = lin(fin(haulKm) ? haulKm : regionalHaul.value, haulScale.good, haulScale.bad);

  const gw = X.groundwater || {};
  const waterAssured = fin(G.waterAssured) ? G.waterAssured
    : (fin(P.averageWater) ? P.averageWater
      : (fin(gw.stress) ? gw.stress : null));
  const waterScore = fin(waterAssured) ? lin(waterAssured, waterScale.good, waterScale.bad) : 0.5;

  const SI = X.inputs || I;
  const registryLoaded = X.competition?.registryLoaded === true
    || Array.isArray(I.analysis?.cascadePlants) || Array.isArray(I.analysis?.plants75)
    || Array.isArray(X.competition?.plants);
  const gridComp = fin(G.competitionShare) ? G.competitionShare : null;
  const compPct = fin(gridComp) ? gridComp
    : (fin(SI.competingByFeed?.napier) ? SI.competingByFeed.napier / 100
      : (fin(SI.competingSupplyPct) ? SI.competingSupplyPct / 100 : (registryLoaded ? 0 : null)));
  const compScore = fin(compPct) ? lin(compPct, compScale.good, compScale.bad) : 0.5;
  const L = X.lfom;
  const FE = X.farmerEconomics;
  const rows = [];
  if (napierW) {
    if (signUnknown) {
      rows.push({
        label: 'Sign-up share',
        weight: W.signUpShare ?? 15,
        value: null,
        known: false,
        omitMidpoint: true,
        step: 'unavailable',
        basis: 'Napier H3 grid not loaded and catchment coverage unavailable — sign-up share unknown. Score is a min–max range; Strong blocked.',
        blockStrong: true,
      });
    } else {
      const band = signUpShare < 0.10 ? 'green' : signUpShare <= 0.25 ? 'amber' : 'red';
      const ringNote = gridOn && fin(G.signUpShare10)
        ? '10 km ring'
        : (gridOn ? 'H3 catchment' : 'implied from coverage');
      rows.push({
        label: 'Sign-up share',
        weight: W.signUpShare ?? 15,
        value: signScore,
        known: true,
        step: signStep || 'estimate',
        measured: Math.round(signUpShare * 1000) / 10,
        unit: '%',
        measuredText: `${(Math.round(signUpShare * 1000) / 10)}% (contract acres / suitable acres, 10 km)`,
        status: signStep === 'live' ? 'Mapped' : 'Estimate',
        basis: gridOn
          ? `${(signUpShare * 100).toFixed(1)}% of suitable H3 acres (${ringNote}; ${band}; ≤${signScale.good * 100}% → 100, ≥${signScale.bad * 100}% → 0).`
          : `Implied sign-up ${(signUpShare * 100).toFixed(1)}% from catchment coverage ×${P.coverage.toFixed(2)} until Napier H3 tiles load (${band}; ≤${signScale.good * 100}% → 100, ≥${signScale.bad * 100}% → 0).`,
      });
    }
    if (FE && fin(FE.score)) {
      const row = {
        label: 'Farmer economics',
        weight: W.farmerEconomics ?? 25,
        value: FE.score,
        known: true,
        step: FE.unverified ? 'estimate' : 'live',
        measured: fin(FE.zoneRatio) ? Math.round(FE.zoneRatio * 100) / 100 : null,
        unit: '×',
        status: FE.unverified ? 'Estimate' : 'Mapped',
        basis: `Napier net / ${FE.mainCrop?.crop || 'main crop'} net = ${fin(FE.zoneRatio) ? FE.zoneRatio.toFixed(2) : '—'}× (acre-weighted zone). ≥1.3 → 100, 1.0 → 50, ≤0.8 → 0.${FE.unverified ? ' Main-crop net unverified (CACP prior) — scored with ±15 pt range.' : ''}`,
      };
      if (FE.unverified && fin(FE.scoreLow) && fin(FE.scoreHigh)) {
        row.low = FE.scoreLow;
        row.high = FE.scoreHigh;
      }
      rows.push(row);
    } else {
      rows.push({
        label: 'Farmer economics',
        weight: W.farmerEconomics ?? 25,
        value: 0.5,
        known: false,
        basis: 'Farmer economics unresolved (no zone villages / main-crop table).',
      });
    }
    rows.push(
      fin(haulKm)
        ? { label: 'Average haul road km', weight: W.haulKm ?? 15, value: haulScore, known: true, measured: Math.round(haulKm * 10) / 10, unit: 'km', status: fin(G.averageHaulKm) ? 'Mapped' : 'Estimate', basis: `${haulKm.toFixed(1)} km procurement-zone haul (${haulScale.good} → 100, ${haulScale.bad} → 0).` }
        : { label: 'Average haul road km', weight: W.haulKm ?? 15, value: haulScore, low: lin(regionalHaul.high, haulScale.good, haulScale.bad), high: lin(regionalHaul.low, haulScale.good, haulScale.bad), known: true, step: 'estimate', measured: regionalHaul.value, unit: 'km', status: 'Estimate', basis: `${regionalHaul.value} km regional planning midpoint (${regionalHaul.low}–${regionalHaul.high} km).` },
      fin(waterAssured)
        ? { label: 'Zone water assurance', weight: W.waterAssured ?? 15, value: waterScore, known: true, measured: Math.round(waterAssured * 100), unit: '%', status: fin(G.waterAssured) ? 'Mapped' : 'Estimate', basis: `Mean water factor ${waterAssured.toFixed(2)} across procurement-zone cells (${waterScale.good} → 100, ${waterScale.bad} → 0).` }
        : { label: 'Zone water assurance', weight: W.waterAssured ?? 15, value: 0.5, known: false, basis: 'Zone water assurance unresolved.' },
      fin(compPct)
        ? { label: 'Competition overlap', weight: W.competition ?? 15, value: compScore, known: true, measured: Math.round(compPct * 100), unit: '%', status: (fin(gridComp) || registryLoaded) ? 'Mapped' : 'Estimate', basis: `${Math.round(compPct * 100)}% competing demand / cell overlap within 100 km (${compScale.good * 100}% → 100, ${compScale.bad * 100}% → 0).` }
        : { label: 'Competition overlap', weight: W.competition ?? 15, value: 0.5, known: false, basis: 'GOBARdhan registry not loaded — unresolved 0.5 midpoint.' },
      L && fin(L.score)
        ? { label: 'Liquid manure land', weight: W.liquidManure ?? 15, value: L.score, known: true, measured: Math.round(L.share25 * 100), unit: '%', measuredText: `${Math.round(L.share25 * 100)}% · ${Math.round(L.landNeededAcres).toLocaleString('en-IN')} acres`, status: 'Mapped', basis: `Surplus LFOM ${Math.round(L.surplusM3Yr).toLocaleString('en-IN')} m³/yr needs ${Math.round(L.landNeededAcres).toLocaleString('en-IN')} acres (${Math.round(L.share25 * 100)}% of cultivated within 25 km). ≤10% → 100, ≥60% → 0.` }
        : { label: 'Liquid manure land', weight: W.liquidManure ?? 15, value: 0.5, known: false, basis: 'LFOM land share unresolved.' },
    );
  }
  const otherShare = otherFeed.reduce((s, o) => s + o.weight, 0);
  if (otherShare > 0 && !napierW) return otherFeed;
  return rows.length ? rows : otherFeed;
}

/** Model 9.0 power: road km to ≥33 kV (60%) + voltage ≥33 (40%). Unknown → no midpoint 50. */
export function powerFactors85(I, X) {
  const W = SITE_SCORE_WEIGHTS.power_factors || { routeKm: 60, voltage: 40 };
  const Sc = SITE_SCORE_SCALES.powerRouteKm || { good: 1, bad: 15 };
  const d = X.power?.lead?.d ?? X.power?.routeKm ?? I.connectionKm;
  const unknown = X.power?.status === 'unknown' || X.power?.blockStrong || !fin(d) || d > 15;
  if (unknown) {
    return [
      { label: 'Power unknown', weight: 100, value: null, known: false, omitMidpoint: true,
        basis: X.power?.factors?.[0]?.basis || 'Nothing within 15 km road at ≥33 kV, or only unknown-voltage substations. Score is a min–max range; Strong blocked.' },
    ];
  }
  const kmScore = lin(d, Sc.good, Sc.bad);
  const kv = X.power?.lead?.voltageKv ?? X.power?.option?.kv ?? null;
  const volt = fin(kv) && kv >= 33 ? 1 : 0.2;
  return [
    { label: 'Road km to ≥33 kV', weight: W.routeKm, value: kmScore, known: true,
      measured: Math.round(d * 10) / 10, unit: 'km', status: 'Mapped',
      basis: `${X.power?.lead?.name || 'Mapped substation'}${kv ? `, ${kv} kV` : ''} at ${d.toFixed(1)} km road (${Sc.good} → 100, ${Sc.bad} → 0). Connection cost = km × ₹/km + bay (unverified).` },
    { label: 'Voltage ≥33 kV', weight: W.voltage, value: volt, known: fin(kv),
      measured: fin(kv) ? kv : null, unit: 'kV', status: 'Mapped',
      basis: fin(kv) ? `${kv} kV for ~1.95 MVA (15 TPD): ≥33 kV required.` : 'Voltage unresolved.' },
  ];
}

export const HARD_GATE_KINDS = new Set(['setback', 'flood', 'landUse', 'roadAccess', 'watercourseSetback']);

export function pendingHardGates(gates = []) {
  return (gates || []).filter(g => HARD_GATE_KINDS.has(g.kind) && g.status === 'pending');
}

/** T1.2: hide numeric score / badge while any hard gate is pending or failed. */
export function hardGateBlocksScore(gates = []) {
  return (gates || []).some(g => HARD_GATE_KINDS.has(g.kind)
    && (g.status === 'pending' || g.status === 'fail' || g.ok === false));
}

export function siteScore(I) {
  const parts = {}, gates = [], caps = [], E = I.evidence || {}, X = I.estimates;
  const weights = X ? SITE_WEIGHTS : LEGACY_WEIGHTS;
  let strategy = null;
  if (X) {
    const R = strategicRoute(I), best = R.best;
    strategy = { bestRoute: best?.mode || null, highestMarginRoute: R.highestMargin?.mode || null, highestMarginKg: R.highestMargin?.marginKg ?? null, basis: R.basis, selectedRoute: I.deliveryMode || null, priceKg: I.priceKg, routes: R.routes, portfolio: R.portfolio ? { members: R.portfolio.members, shares: R.portfolio.shares, feasible: R.portfolio.feasible, basis: R.portfolio.basis, baseMarginKg: best.marginKg, downsideMarginKg: best.downsideMargin, spread: best.spread, route: best } : null };
    const ef = economicsFactors(I, R), ec = composite(ef, 0.08);
    parts.economics = { v: ec.v, low: ec.low, high: ec.high, ulow: ec.ulow, uhigh: ec.uhigh, unresolvedWeight: ec.unresolvedWeight, status: best ? (I.economics?.complete ? 'confirmed' : 'modelled') : 'unknown', factors: ef,
      fields: ef._fields || null,
      short: best ? `${best.label || ROUTE_NAMES[best.mode] || best.mode}: net all-in ₹/kg` : 'Route economics unavailable',
      note: `Model 9.0 Running cost on the chosen route (${R.basis}): single net all-in ₹/kg (delivery net of GAIL + power + feedstock + capital + site works). Separate distance and power ₹/kg factors removed.` };
    const factors = offtakeFactors(I, R), c = composite(factors);
    const zero = I.offtakeCoverage === 0 && E.offtake;
    const offtakeGate = factors[0]?.gate || I.routePlan?.offtake?.gate;
    parts.offtake = { gail: gailRoute(I, R), v: zero ? 0 : c.v, low: zero ? 0 : c.low, high: zero ? 0 : c.high, ulow: zero ? 0 : c.ulow, uhigh: zero ? 0 : c.uhigh, unresolvedWeight: zero ? 0 : c.unresolvedWeight, status: E.offtake ? 'confirmed' : 'modelled', factors,
      gate: offtakeGate || null,
      short: `${fin(I.analysis?.tapoff?.d) ? `Tap-off ${I.analysis.tapoff.d.toFixed(1)} km · ` : ''}${I.routePlan?.offtake ? `${Math.round(clamp(I.routePlan.offtake.placeableShare) * 100)}% placeable · certainty ${Math.round(clamp(I.routePlan.offtake.certainty) * 100)}%` : (I.offtakeCoverage != null ? `${Math.round(clamp(I.offtakeCoverage) * 100)}% quantity accepted` : `GAIL via ${ROUTE_NAMES[gailRoute(I, R).mode] || gailRoute(I, R).mode}`)}`,
      note: 'Model 9.0 offtake: certainty of selling all output. Pipeline confirmed entry = 1.0; cascade share = 0.8. Score = 25 × Σ(share × certainty). Gate amber under 100% placeable, red under 60%.' };
    const P = X.procurement?.selected, F = X.feedstock;
    if (P && F) {
      const share = F.unresolvedShare || 0;
      const landStep = I.landDataStep ?? X.coverage?.land;
      const landUnresolved = landStep === false || landStep === 'estimate' || landStep === 'unavailable' || landStep == null;
      const landW = landUnresolved ? F.napierFraction * PROCUREMENT_WEIGHTS.land : 0;
      const otherFeed = (F.others || []).map(o => ({ label: o.name, weight: Math.round(o.share * 100), value: o.quantified ? clamp(o.coverage) : 0.5, known: o.quantified, basis: o.auto ? `${o.coverage.toFixed(2)}× estimated supply / requirement (mapped goshalas and dairy farms; herd, collectable and supplied shares are planning priors; unmapped sites would add)` : o.quantified ? `${o.coverage.toFixed(2)}× entered supply / requirement` : 'No quantified surplus: unresolved' }));
      const feedFactors = feedstockFactors85(I, P, F, X, otherFeed);
      const feedComp = composite(feedFactors);
      const feedUnknown = feedFactors.some(f => f.blockStrong && f.omitMidpoint && f.known === false);
      const feedV = feedUnknown ? null : feedComp.v, feedLow = feedComp.low, feedHigh = feedComp.high;
      parts.feedstock = {
        v: feedV, low: feedLow, high: feedHigh,
        ulow: feedUnknown ? feedComp.ulow : clamp(landUnresolved ? Math.min((feedV ?? 0) - 0.5, F.low, feedLow) : (feedV ?? 0) - share * 0.5),
        uhigh: feedUnknown ? feedComp.uhigh : clamp(landUnresolved ? Math.max((feedV ?? 1) + 0.5, F.high, feedHigh) : (feedV ?? 1) + share * 0.5),
        unresolvedWeight: feedUnknown ? 100 : Math.min(100, Math.round(share * 100 + landW)),
        status: feedUnknown ? 'unknown' : (E.feedstock ? 'confirmed' : share >= 0.5 || !P.observed ? 'unknown' : 'modelled'),
        blockStrong: feedUnknown,
        short: feedUnknown ? 'Sign-up share unknown (Napier grid not loaded)' : `₹${Math.round(P.deliveredPerT)}/t delivered; ${P.coverage.toFixed(1)}× screened Napier supply`,
        factors: feedFactors,
        note: 'Prompt B feedstock: sign-up share 40%, haul km 15%, zone water assurance 15%, competition overlap 15%, liquid manure land 15%. Missing grid + coverage → unknown (Strong blocked). Delivered ₹/t is scored only in Location cost.',
      };
    }
    const W = X.water;
    parts.water = { v: W.value, low: W.low, high: W.high, ulow: W.ulow ?? W.value, uhigh: W.uhigh ?? W.value, unresolvedWeight: W.unresolvedWeight || 0, status: W.status, factors: W.factors, short: W.status === 'confirmed' ? 'Tested supply / demand' : `Regional groundwater; ${X.groundwater.n} wells`, note: `Model 9.0 water: category 50%, Theil–Sen pre-monsoon trend 30% (weight folds into category when trend unknown), need-vs-source 20%. ${W.quality}` };
    const pf = powerFactors85(I, X);
    const pc = composite(pf);
    const powerUnknown = X.power?.status === 'unknown' || X.power?.blockStrong || pc.omitMidpoint;
    parts.power = {
      v: powerUnknown ? null : pc.v, low: pc.low, high: pc.high, ulow: pc.ulow, uhigh: pc.uhigh,
      unresolvedWeight: powerUnknown ? 100 : pc.unresolvedWeight,
      status: powerUnknown ? 'unknown' : (X.power.status || 'modelled'),
      factors: pf, blockStrong: powerUnknown,
      short: powerUnknown ? 'Power unknown' : (X.power.lead ? `${X.power.lead.name}, ${X.power.lead.voltageKv} kV, ${X.power.lead.d.toFixed(1)} km road` : 'Power access unresolved'),
      note: 'Model 9.0 power: road km to ≥33 kV 60%, voltage ≥33 kV 40%. Connection cost = km × ₹/km + bay (unverified). Unknown → range only, never neutral 50; Strong blocked.',
    };
  } else {
    if (I.analysis?.score != null || I.offtakeCoverage != null) {
      const network = I.analysis?.score == null ? 0.5 : clamp(I.analysis.score / 100), q = I.offtakeCoverage;
      let v = q != null ? clamp(q) : network; if (I.deliveryCostKg != null && I.priceKg > 0) v = 0.6 * v + 0.4 * lin(I.deliveryCostKg / I.priceKg, 0, 0.25); if (q === 0 && E.offtake) v = 0;
      parts.offtake = { v, short: q != null ? `${Math.round(q * 100)}% quantity matched` : 'Network screen only', note: 'Legacy manual mode.' };
    }
    if (I.needAcres === 0 && I.feedCoverage != null) parts.feedstock = { v: Math.min(1, I.feedCoverage), short: 'Selected feedstock supply coverage', note: 'Supply must be confirmed by source and month.' };
    else if (I.napierAble25 != null && I.needAcres > 0) { const ratio = I.napierAble25 / I.needAcres; parts.feedstock = { v: I.feedCoverage == null ? Math.min(1, ratio / 1.5) : Math.min(ratio / 1.5, I.feedCoverage, 1), short: `${ratio.toFixed(1)}× estimated land coverage`, note: 'Potential land is not contracted supply.' }; }
    if ((I.waterSupplyM3Day > 0 || (E.water && I.waterSupplyM3Day === 0)) && I.waterM3Day > 0) parts.water = { v: Math.min(1, I.waterSupplyM3Day / I.waterM3Day), short: `${Math.round(I.waterSupplyM3Day)} / ${Math.round(I.waterM3Day)} m³/day`, note: 'Entered water balance.' };
    const options = (I.powerOptions || []).filter(x => x.suitable && Number.isFinite(x.d));
    if (I.powerConfirmed) parts.power = { v: 1, short: 'Connection feasibility confirmed', note: 'User confirmed.' };
    else if (options.length) { const b = options.sort((a, b) => a.d - b.d)[0]; parts.power = { v: 0.7 * lin(b.d, 0.2, 12), short: `${b.voltageKv} kV candidate ${b.d.toFixed(1)} km`, note: 'Capacity and sanction unconfirmed.' }; }
  }
  {
    const cfg = {
      km: I.setbackKm ?? HABITATION_SETBACK.km,
      advisoryKm: HABITATION_SETBACK.advisoryKm ?? HABITATION_SETBACK.km ?? 1.5,
      regulatoryKm: I.regulatorySetbackKm ?? HABITATION_SETBACK.regulatoryKm ?? 0.3,
      watercourseKm: HABITATION_SETBACK.watercourseKm ?? 0.1,
    };
    const H = I.habitation || { km: I.villageKm, basis: I.setbackBasis || null };
    gates.push(setbackGate(H, cfg, E.setback, {
      pt: I.analysis?.pt,
      osm: I.osm,
      habitation: I.habitationCells || I.osm?.habitation || null,
      overture: I.overture || null,
      settlements: I.overture?.settlements || I.osm?.settlements || null,
      water: I.osm?.water,
      wells: I.osm?.wells,
      buildings: I.buildings,
    }));
  }
  if (I.mixValid === false) gates.push({ ok: false, text: 'Feedstock gas shares must total 100% before comparing feasibility or profit.' });
  if (E.feedstock && !(I.feedCoverage >= 1)) gates.push({ ok: false, text: 'Entered feedstock supply does not cover the planned recipe after reserve.' });
  if (E.offtake && !(I.offtakeCoverage >= 1)) gates.push({ ok: false, text: I.offtakeCoverage === 0 ? 'Confirmed buyer acceptance is zero.' : 'Entered buyer acceptance does not cover full planned output.' });
  // Offtake placeable red/amber lives on parts.offtake.gate (Model 9.0); not a site-level gate that
  // would crowd out economics blockers or empty-pin "can't decide".
  if ((!X || E.water) && I.waterSupplyM3Day >= 0 && I.waterSupplyM3Day < I.waterM3Day && (I.waterSupplyM3Day > 0 || E.water)) gates.push({ ok: false, text: 'Entered plant water supply is below demand.' });
  const floodG = floodGate(I.flood, E.flood, FLOOD_GATE, { mitigation: I.floodMitigation === true, inputs: I });
  gates.push(floodG);
  // Model 8.5: auto platform when flood is review/fail unless HFL marked safe (capex flows through Site works).
  const platform = autoFloodPlatform(I, floodG);
  if (platform.auto || (platform.floodMitigation && floodG.status !== 'pass')) {
    I._autoFloodPlatform = platform;
  }
  gates.push(landUseGate(I, I.land || I.estimates?.land || null, LAND_USE_GATE, I.habitation || { km: I.habitationKm, basis: I.habitationBasis }));
  gates.push(roadAccessGate(I, I.osm || null));
  if (E.protected === 'fail' || E.title === 'fail') gates.push({ ok: false, kind: 'title', text: 'An entered land-title or protected-area check fails.' });
  const have = Object.keys(parts).length, of = Object.keys(weights).length;
  const pendingHard = pendingHardGates(gates);
  const noWells25 = !!X && (X.groundwater?.n ?? 0) === 0 && !I.evidence?.water;
  const blockStrong = !!parts.power?.blockStrong || parts.power?.status === 'unknown'
    || !!parts.feedstock?.blockStrong || (parts.feedstock?.status === 'unknown' && parts.feedstock?.v == null)
    || noWells25
    || pendingHard.length > 0;
  // Midpoint skips null-v parts (power / feedstock unknown). Renormalise only when some present parts are null;
  // incomplete part sets (legacy / missing estimates) keep absolute weights so provisional stays e.g. 35.
  const nullPresent = Object.values(parts).some(p => p.v == null);
  const knownWeight = Object.entries(parts).reduce((s, [k, p]) => s + (p.v == null ? 0 : weights[k]), 0) || 100;
  const weighted = side => {
    if (!side) {
      return Object.entries(parts).reduce((s, [k, p]) => {
        if (p.v == null) return s;
        if (nullPresent) return s + (weights[k] / knownWeight) * 100 * p.v;
        return s + weights[k] * p.v;
      }, 0);
    }
    return Object.entries(parts).reduce((s, [k, p]) => s + weights[k] * (p[side] ?? (p.v == null ? (side === 'low' ? 0 : 1) : clamp(p.v + (side === 'low' ? -0.12 : 0.12)))), 0);
  };
  const raw = have ? Math.round(weighted()) : null;
  const score = have === of ? raw : null;
  const range = have === of ? [Math.min(raw ?? 0, Math.round(weighted('low'))), Math.max(raw ?? 100, Math.round(weighted('high')))] : null;
  const unresolvedRange = have === of ? [0, 1].map(end => Math.round(Object.entries(parts).reduce((s, [k, p]) => s + weights[k] * ((end ? p.uhigh : p.ulow) ?? (p.v == null ? end : p.v)), 0))) : null;
  const unresolved = Object.keys(parts).filter(k => parts[k].status === 'unknown' || (parts[k].unresolvedWeight || 0) >= 30);
  const unresolvedPoints = Object.entries(parts).reduce((s, [k, p]) => s + weights[k] * (p.unresolvedWeight || 0) / 100, 0);
  const result = {
    score, range, unresolvedRange, unresolvedPoints: Math.round(unresolvedPoints),
    tierChangePossible: unresolvedRange ? tierOf(unresolvedRange[0]) !== tierOf(unresolvedRange[1]) : null,
    provisional: raw, raw, parts, gates, caps, have, of, weights, strategy,
    ai: !!X?.coverage.ai, modelVersion: activeModelVersion(I.scoringModel), unresolved,
    blockStrong, bandCap: pendingHard.length ? 79 : (blockStrong ? 79 : null),
  };
  return attachScoreLedger(result, I);
}

// Flood gate: screening data can fail or flag a site for review but never passes it without both metrics.
// A field check ('pass' / 'fail') overrides the screen; both are shown.
// FAIL only on official observed polygons (precision official + sourceMapId), pin occurrence > fail %,
// or water-based HAND < handFailM within waterHandFailKm. Estimated/placeholder polygons → REVIEW only.
export function floodGate(F, field, G = FLOOD_GATE, opts = {}) {
  const occ = F?.occurrencePct, max = F?.maxOccurrence500m, hand = F?.hand, drainKm = F?.drainDistanceKm, why = [];
  const demOnly = F?.drainSource === 'dem' || (F?.drainSource == null && /no mapped water/i.test(F?.drainBasis || ''));
  const demNote = demOnly ? ' (DEM-only drainage; confirm on site)' : '';
  const failKm = G.waterHandFailKm ?? 1, reviewKm = G.waterHandReviewKm ?? G.drainRadiusKm ?? 2;
  const obs = F?.observedFlood, obsBuf = G.observedBufferM ?? G.bufferM ?? 500;
  const failReasons = [], reviewReasons = [];
  const officialHit = obs?.officialHit === true || (obs?.hit && (obs.features || []).some(f => f.inside && f.official));
  const estimatedHit = obs?.hit && !officialHit;

  if (officialHit) failReasons.push(`inside official observed flood extent (${(obs.events || []).join(', ') || 'event'})`);
  else if (estimatedHit) reviewReasons.push('Reported flooding nearby (unverified)');
  if (fin(occ) && occ > G.occurrenceFailPct) failReasons.push(`water seen at the pin in ${occ}% of observations`);
  if (fin(hand) && hand < G.handFailM && !demOnly) {
    // Unknown drain distance: treat as fail (conservative). Near drain ≤ failKm → fail; else ≤ reviewKm → review.
    if (!fin(drainKm) || drainKm <= failKm) failReasons.push(`water-based HAND ${hand} m < ${G.handFailM} m with drain ${fin(drainKm) ? `${drainKm} km ≤ ${failKm} km` : 'distance unknown'}`);
    else if (drainKm <= reviewKm) reviewReasons.push(`water-based HAND ${hand} m < ${G.handFailM} m at ${drainKm} km (1–${reviewKm} km band)`);
  }

  if (demOnly && fin(hand) && hand < G.handReviewM) reviewReasons.push(`DEM-only HAND ${hand} m below the ${G.handReviewM} m review level${demNote}`);
  else if (demOnly && fin(hand) && hand < G.handFailM) reviewReasons.push(`DEM-only HAND ${hand} m below the ${G.handFailM} m fail level${demNote}`);
  else if (!demOnly && fin(hand) && hand >= G.handFailM && hand < G.handReviewM) reviewReasons.push(`HAND ${hand} m below the ${G.handReviewM} m review level`);
  if (fin(max) && max > G.occurrenceFailPct) reviewReasons.push(`water within ${G.bufferM} m in up to ${max}% of observations`);
  if (!obs?.hit && obs && fin(obs.nearestM) && obs.nearestM <= obsBuf) {
    const nearOfficial = (obs.features || []).some(f => f.official && fin(f.nearestM) && f.nearestM <= obsBuf);
    reviewReasons.push(nearOfficial
      ? `official observed flood within ${obs.nearestM} m (events ${(obs.events || []).join(', ') || 'listed'})`
      : 'Reported flooding nearby (unverified)');
  }

  let status = failReasons.length ? 'fail' : reviewReasons.length ? 'review' : fin(occ) && fin(hand) ? 'pass' : 'pending';
  why.push(...failReasons, ...reviewReasons);

  // Mitigation: platform raise turns a screen fail into review (mitigated); field check still overrides.
  const mitigated = opts.mitigation === true || F?.floodMitigation === true || opts.inputs?.floodMitigation === true;
  let mitigationNote = '';
  if (mitigated && (status === 'fail' || status === 'review')) {
    status = 'review';
    mitigationNote = ' · mitigated: raise platform 2 m above highest flood level (confirm HFL on site)';
  }

  const screen = status === 'pending' ? (F?.error ? `screen unavailable: ${F.error}` : 'flood screen pending')
    : `screen ${status}: JRC occurrence ${occ ?? '—'}% at pin, max ${max ?? '—'}% within ${G.bufferM} m; height above drainage ${hand ?? '—'} m${fin(drainKm) ? ` (${drainKm} km)` : ''}${why.length ? ` (${why.join('; ')})` : ''}${mitigationNote}`;
  if (field === 'pass' || field === 'fail') return { ok: field === 'pass', kind: 'flood', status: field, screen: status, mitigated, text: `Flood and drainage: field check ${field} (${screen}).` };
  return {
    ok: status === 'pass' ? true : status === 'fail' ? false : null, kind: 'flood', status, screen: status, mitigated,
    evidence: { occurrence: occ, hand, drainKm, drainSource: F?.drainSource, observed: obs || null },
    text: status === 'pending' ? `Flood check pending (${screen}).` : `Flood and drainage ${screen}. Confirm on site.`,
  };
}

// B. Evidence completeness: weighted share of each part supported by observation or confirmation.
export function evidenceIndex(S, I) {
  const E = I.evidence || {}, X = I.estimates || {}, P = X.procurement?.selected;
  const level = {
    offtake: E.offtake ? 1 : I.offtakeCoverage != null ? 0.6 : 0.25,
    feedstock: E.feedstock ? 1 : Math.max(0.05, (P?.observed ? (X.groundwater?.n ? 0.45 : 0.35) : 0.1) - 0.3 * (X.feedstock?.unresolvedShare || 0)),
    water: E.water ? 1 : X.groundwater?.n >= 3 && X.groundwater?.category !== 'unknown' ? 0.45 : X.groundwater?.n ? 0.3 : 0.1,
    power: I.powerConfirmed ? 1 : X.power?.option ? clamp(X.power.option.evidence.value - 0.3) : 0.1,
    economics: I.economics?.complete ? 0.6 : 0.2,
  };
  const value = Object.entries(S.weights || SITE_WEIGHTS).reduce((s, [k, w]) => s + w * level[k], 0);
  return { value: Math.round(value), level, label: value >= 70 ? 'High' : value >= 40 ? 'Medium' : 'Low', basis: 'Confirmed evidence 100%; entered/observed data 25–60%; planning priors 5–25%. Weighted with the score weights.' };
}

/** Economics used for verdict constraints and displayed margins: score-basis route, not the user's plan alone. */
export function basisEconomicsView(S, I) {
  if (I.basisEconomics && fin(I.basisEconomics.marginKg)) return I.basisEconomics;
  if (S?.strategy?.bestRoute === 'portfolio' && S.strategy.portfolio) {
    const P = S.strategy.portfolio, R = P.route || {};
    return { ...I.economics, marginKg: P.baseMarginKg ?? R.marginKg, downsideMargin: P.downsideMarginKg ?? R.downsideMargin, costKg: R.costKg ?? I.economics?.costKg };
  }
  const row = S?.strategy?.routes?.find(r => r.mode === S?.strategy?.bestRoute);
  if (row && fin(row.marginKg)) return { ...I.economics, marginKg: row.marginKg, downsideMargin: row.downsideMargin, costKg: row.costKg, costs: { ...I.economics?.costs, delivery: row.deliveryKg, feedstock: row.feedKg, power: row.powerKg, capital: row.capitalKg } };
  return I.economics;
}

// C. Constraints that a high proximity score cannot override.
export function constraints(S, I) {
  const out = [], C = basisEconomicsView(S, I), plan = I.economics, P = I.estimates?.procurement?.selected, inv = I.estimates?.inputs?.inventorySummary;
  for (const g of S.gates.filter(g => g.ok === false)) out.push({ severity: 'critical', kind: g.kind || 'gate', text: g.text });
  for (const g of S.gates.filter(g => g.status === 'review')) out.push({ severity: 'material', kind: g.kind || 'review', text: g.text });
  if (C?.marginKg != null && C.marginKg < 0) out.push({ severity: 'critical', kind: 'economics', text: `Base margin is −₹${Math.abs(C.marginKg).toFixed(2)}/kg after full delivered cost and annualised capital.` });
  else if (C?.downsideMargin != null && C.downsideMargin < 0) out.push({ severity: 'material', kind: 'economics', text: `Downside margin is −₹${Math.abs(C.downsideMargin).toFixed(2)}/kg (${DOWNSIDE_TEXT}).` });
  // FOM income is a strength, never a constraint. Disposal shortfall stays material without income wording.
  const G = (plan || C)?.digestate;
  if (G?.coverage != null && G.coverage < 1) {
    const pot = Math.round(G.potentialFomT ?? G.digestateT).toLocaleString('en-IN');
    out.push({ severity: 'material', kind: 'digestate', text: `Estimated FOM demand within ${G.radiusKm} km absorbs ${Math.round(G.coverage * 100)}% of ${pot} t/yr saleable FOM (digestate × ${G.solidsRecovery ?? '—'} solids recovery); ${Math.round(G.disposalT).toLocaleString('en-IN')} t/yr unsold product disposal at ₹${DISPOSAL_INR_T}/t (₹${((plan || C).costs?.digestateDisposal ?? 0).toFixed(2)}/kg).` });
  }
  if (P && P.requiredT > 0 && P.shortfallT / P.requiredT > 0.1) out.push({ severity: 'material', kind: 'supply', text: `Screened Napier supply inside ${P.radius} km covers ${Math.round(100 * P.sourcedT / P.requiredT)}% of demand; the gap is costed as outside supply but not identified.` });
  if (inv?.annualShortfallT > 0 && I.evidence?.feedstock) out.push({ severity: 'critical', kind: 'supply', text: `Confirmed annual feedstock shortfall of ${Math.round(inv.annualShortfallT).toLocaleString('en-IN')} t.` });
  return out;
}

// D. Information flags: context only. Never used in the score, gates, constraints or verdict.
export function infoFlags(I) {
  const flags = [], ga = I.analysis?.ga, r = ga?.residual_tpd ?? ga?.residual, out = (I.tpd || 0) * (I.utilisationPct ?? 100) / 100;
  if (fin(r) && r < out) flags.push({ kind: 'info', text: `Mapped GA residual ${+r.toFixed(2)} TPD is below planned output ${+out.toFixed(2)} TPD. Check adjacent GA, trunk cluster or cascade outlets before relying on this GA.` });
  const conc = I.estimates?.inputs?.cascadePlan?.concentration?.note || I.cascadePlan?.concentration?.note;
  if (conc) flags.push({ kind: 'info', text: conc });
  const TF = trunkFeasibility(I, offtakeCfg(I));
  if (TF.mode === 'needs_cluster_partner') flags.push({ kind: 'info', text: TF.text });
  else if (TF.capacityFlag === 'IP capacity unconfirmed') flags.push({ kind: 'info', text: 'IP capacity unconfirmed: no published intake limit at this tap-off; not scored as a penalty.' });
  else if (TF.capacityFlag) flags.push({ kind: 'info', text: TF.capacityFlag });
  const A = I.analysis || {}, nearPlant = A.plant?.d != null && A.plant.d <= 5 && !I.ownPlantId;
  if (nearPlant) flags.push({ kind: 'info', text: 'A registered plant is within 5 km of this pin and “Your registered project” is not selected — select it so your own plant is not counted as a neighbour.' });
  return flags;
}

/**
 * Model 9.0: verdict follows the score band.
 * under 40 Not recommended · 40–59 Possible but weak · 60–79 Feasible with conditions · 80+ Strong.
 * Any failed gate = Not feasible. Power-unknown caps Strong.
 */
export function feasibilityVerdict(S, I, extra = {}) {
  const C = basisEconomicsView(S, I);
  const P = I.estimates?.procurement?.selected;
  const coverage = P && fin(P.coverage) ? P.coverage : (fin(I.feedCoverage) ? I.feedCoverage : null);
  const landStep = I.estimates?.coverage?.land ?? I.landDataStep;
  const coverageKnown = I.feedCoverageSource === 'entered' || I.evidence?.feedstock === true
    || (landStep != null && landStep !== false && landStep !== 'estimate' && landStep !== 'unavailable');
  const missing = decisiveMissing(I, S);
  const gates = S.gates || [];
  const gateFail = gates.some(g => g.ok === false || g.status === 'fail')
    || (fin(C?.marginKg) && C.marginKg <= 0)
    || (coverageKnown && coverage != null && coverage < 1);
  const pendingHard = pendingHardGates(gates);
  const gateReview = gates.some(g => g.status === 'review' || g.ok == null);
  const powerKm = I.estimates?.power?.lead?.d ?? I.connectionKm;
  const powerFar = fin(powerKm) && powerKm > 10;
  const A = I.analysis || {};
  const tap = A.tapoff?.d, cgs = A.cgs?.d;
  const injKm = fin(tap) && fin(cgs) ? Math.min(tap, cgs) : fin(tap) ? tap : cgs;

  const stressDscr = extra.stressMinDscr ?? I.investment?.minDscrPostRampStress ?? I.investment?.minDscrP90 ?? null;
  const stressDscrFail = false; // combined stress is informational only (Model 9.0)

  const band = scoreBand(S.score, {
    blockStrong: S.blockStrong || pendingHard.length > 0,
    bandCap: pendingHard.length ? 79 : S.bandCap,
  });
  let outcome = band.verdict || band.label || 'Feasible with conditions';
  let tone = band.id === 'strong' ? 'green' : band.id === 'problem' ? 'red' : 'amber';
  let headline = outcome;

  if (gateFail) {
    outcome = 'Not feasible'; headline = 'Not feasible'; tone = 'red';
  } else if (pendingHard.length) {
    const g0 = pendingHard[0];
    const gateName = g0.kind === 'setback' ? 'setback'
      : g0.kind === 'flood' ? 'flood'
        : g0.kind === 'landUse' ? 'land use'
          : g0.kind === 'roadAccess' ? 'road access'
            : g0.kind === 'watercourseSetback' ? 'well / water course'
              : g0.kind || 'site check';
    outcome = `Not yet verified: ${gateName}`;
    headline = outcome;
    tone = 'amber';
  } else if (missing.length) {
    const undecided = cantDecideVerdict(missing);
    outcome = undecided.outcome; tone = undecided.tone; headline = undecided.headline;
  }

  const why = [];
  const watchOuts = [];
  if (fin(injKm) && injKm <= 20) why.push(`GAIL injection point ${injKm.toFixed(1)} km away`);
  else if (fin(injKm) && injKm > 20) watchOuts.push(`GAIL injection point ${injKm.toFixed(1)} km away (>20 km — cascade or longer spur)`);
  else if (fin(A.cng?.d)) why.push(`Nearest CNG outlet ${A.cng.d.toFixed(1)} km away (cascade)`);
  if (coverage != null && coverage >= 1) why.push(`Napier land for ${coverage.toFixed(1)}× your need within ${P?.radius ?? 25} km`);
  else if (coverage != null) watchOuts.push(`Napier coverage only ${coverage.toFixed(1)}× within ${P?.radius ?? 25} km`);
  if (fin(C?.marginKg) && C.marginKg > 0) why.push(`Profit ₹${C.marginKg.toFixed(0)}/kg after all costs`);
  else if (fin(C?.marginKg)) watchOuts.push(`Base margin ₹${C.marginKg.toFixed(0)}/kg is not positive`);
  if (fin(C?.upfrontCr)) why.push(`Plant investment about ₹${C.upfrontCr.toFixed(0)} crore`);
  if (why.length < 3 && fin(powerKm) && powerKm <= 10) why.push(`Power connection about ${powerKm.toFixed(1)} km`);
  if (fin(powerKm) && powerKm > 10) watchOuts.push(`Nearest mapped substation/line is ${powerKm.toFixed(1)} km`);
  while (why.length > 3) why.pop();

  const conditions = [];
  for (const g of gates.filter(g => g.advisory || g.status === 'review' || g.ok == null)) {
    if (g.kind === 'flood') {
      const mit = FLOOD_MITIGATION, lakh = Math.round((mit.platformRaiseM * mit.plantFootprintAcres * mit.fillLakhPerAcreMetre));
      conditions.push(`Flood: get the highest flood level from the local revenue office; if the plot is under ${mit.platformRaiseM} m above it, budget about ₹${lakh} lakh to raise the platform.`);
    } else if (g.kind === 'setback') {
      conditions.push(g.advisory
        ? `Advisory: prefer ≥1.5 km from the village edge (CPCB fail line is 300 m to dwellings, 100 m to wells/water courses).`
        : (g.text || 'Confirm habitation and well/water-course setbacks on the ground.'));
    } else if (g.kind === 'landUse') conditions.push((g.text || 'Land use at pin needs review.'));
    else conditions.push((g.text || 'Confirm the open site check.').replace(/\bHAND\b/gi, 'height above drainage').replace(/\bRSS\b/g, 'combined stress'));
  }
  if (fin(C?.downsideMargin) && C.downsideMargin <= 0) conditions.push(`Downside profit is negative (₹${C.downsideMargin.toFixed(2)}/kg). Lock gas price, Napier contracts and power tariff before committing.`);
  if (coverage != null && coverage >= 1 && coverage < 1.5) conditions.push(`Napier coverage is ${coverage.toFixed(1)}× — thin. Sign farmer agreements for more acres inside ${P?.radius ?? 25} km, or shrink plant size.`);
  if (powerFar) conditions.push(`Nearest mapped substation/line is ${powerKm.toFixed(1)} km. Get a DISCOM feasibility letter for route, voltage and cost.`);
  if (fin(stressDscr)) conditions.push(`Combined stress debt cover ${stressDscr.toFixed(2)}× (informational only; bankability uses base ≥1.3 and bad-year ≥1.0).`);

  const nextChecks = [
    'Agree GAIL commercial terms: quantity, delivery point, pressure and gas quality',
    'Register plant under GOBARdhan / GAIL synchro scheme',
    'Get an EPC quote for the plant',
    'Sign Napier farmer / lease agreements for the acreage you need',
    'Ask the DISCOM for a feasibility letter',
    'Verify land title and boundaries',
  ];

  const annualKg = C?.annualKg;
  const yearlyCashCr = fin(C?.annualCash) ? C.annualCash / 1e7
    : (fin(C?.cashOperatingKg) && fin(C?.priceKg) && fin(annualKg)
      ? (C.priceKg - C.cashOperatingKg - (C.financingKg || 0)) * annualKg / 1e7 : null);
  const yearlyProfitCr = fin(C?.marginKg) && fin(annualKg) ? C.marginKg * annualKg / 1e7 : null;
  const paybackCash = fin(C?.upfrontCr) && yearlyCashCr > 0 ? C.upfrontCr / yearlyCashCr : null;
  const waterM = (() => {
    const gw = I.gw; if (!gw) return I.estimates?.groundwater?.summer ?? I.estimates?.groundwater?.depth;
    return dryDepth(gw);
  })();
  const keyNumbers = {
    investmentCr: C?.upfrontCr ?? null,
    profitBase: C?.marginKg ?? null,
    profitDown: C?.downsideMargin ?? null,
    yearlyCashCr,
    yearlyProfitCr,
    paybackYears: paybackCash,
    injectionKm: injKm ?? null,
    napierCoverage: coverage,
    waterDepthM: fin(waterM) ? waterM : null,
    substationKm: fin(powerKm) ? powerKm : null,
    stressDscr: stressDscr,
  };

  const undecided = outcome === 'CAN\'T DECIDE YET' ? cantDecideVerdict(missing) : null;
  if (undecided) { headline = undecided.headline; }
  const summary = undecided?.summary || (outcome === 'Not feasible'
    ? 'A hard gate fails, base profit is not positive, or Napier coverage is below 1× — do not proceed on current evidence.'
    : outcome === 'Strong'
      ? 'Score is Strong and no hard site gate fails.'
      : `${outcome}: score band ${band.min}–${band.max}. Close open conditions before committing.`);

  return { outcome, headline, tone, why, watchOuts, conditions, nextChecks, keyNumbers, coverage, gateFail, gateReview, summary, missing, stressDscrFail, band };
}

export function decide(S, I, extra = {}) {
  const E = I.evidence || {}, gaps = [], market = basisEconomicsView(S, I);
  const basisRoute = I.basisRoute || S.strategy?.bestRoute;
  if (S.have < S.of) gaps.push(`${S.of - S.have} parts unavailable`);
  if (!E.offtake) gaps.push('GAIL offtake assumed; injection / cascade acceptance not yet applied for');
  if (!E.feedstock) gaps.push('monthly feedstock and farm irrigation unconfirmed');
  if (!E.water) gaps.push('sustainable water supply at this pin unconfirmed');
  if (!I.powerConfirmed) gaps.push('DISCOM capacity and route unconfirmed');
  if (!E.setback) gaps.push('habitation boundary unverified');
  for (const [k, label] of [['title', 'land title'], ['flood', 'flood and drainage'], ['protected', 'forest / protected land']]) if (E[k] !== 'pass') gaps.push(`${label} check pending`);
  if (I.gw?.age_days > 120) gaps.push('regional groundwater reading over 120 days old');
  const blockers = constraints(S, I), critical = blockers.filter(c => c.severity === 'critical'), material = blockers.filter(c => c.severity === 'material');
  const evidence = I.estimates ? evidenceIndex(S, I) : null;
  const FV = feasibilityVerdict(S, I, extra);
  // First-screen verdict is FEASIBLE / WITH CONDITIONS / NOT FEASIBLE; score remains for ranking.
  const title = FV.headline, tone = FV.tone, summary = FV.summary, investigate = FV.outcome;
  const routeQuote = basisRoute === 'portfolio' ? 'delivery-route' : ROUTE_NAMES[basisRoute] || 'delivery';
  // Model 8.8: tap-off is always on/full — GAIL/PIL item is commercial terms only (no status confirm).
  const verify = [
    ...(I.estimates ? [{ k: 'economics', bad: !(I.economics?.complete), text: `Get EPC, feedstock and ${routeQuote} quotations; Location cost uses planning values until quotes are entered.` }] : []),
    { k: 'offtake', bad: !E.offtake, text: 'Agree GAIL commercial terms in writing: quantity, delivery point, pressure and gas quality.' },
    { k: 'feedstock', bad: !E.feedstock, text: `Confirm monthly supply, irrigation and contracts; Napier needs about ${Math.round(extra.acres || 0).toLocaleString('en-IN')} acres before supply reserve.` },
    { k: 'water', bad: !E.water, text: `Test seasonal yield, quality and recovery at this pin against ${Math.round(I.waterM3Day || 0)} m³/day. Monitoring levels are not bore depth.` },
    { k: 'power', bad: !I.powerConfirmed, text: `Ask the DISCOM for a feasibility letter: ${Math.round(extra.kva || 0)} kVA, supply voltage, feeder headroom, route, charges and lead time.` },
    { k: 'site', bad: !E.setback, text: 'Verify plot boundaries, habitation setback, access, flood/drainage, title and protected land.' },
  ];
  const confidence = evidence ? (critical.length ? 'Low' : evidence.label) : (!gaps.length ? 'High' : gaps.length <= 3 && S.have === 4 ? 'Medium' : 'Low');
  const G = market?.digestate || I.economics?.digestate;
  const strengthNotes = [];
  if (G?.fomNetAnnual > 0) {
    strengthNotes.push({ kind: 'fom', text: `Net FOM income ₹${Math.round(G.fomNetAnnual / 1e5).toLocaleString('en-IN')} lakh/yr on ${Math.round(G.soldFomT || 0).toLocaleString('en-IN')} t sold (${Math.round(Math.min(1, G.coverage ?? 0) * 100)}% of saleable FOM absorbed locally).` });
  }
  return { tone, title, summary, investigate, feasibility: FV, cap: null, confidence, evidence, constraints: blockers, gaps, flags: infoFlags(I), basisRoute,
    strengths: Object.keys(S.parts).filter(k => S.parts[k].v >= 0.7 && S.parts[k].status !== 'unknown'), strengthNotes, weak: Object.keys(S.parts).filter(k => S.parts[k].v < 0.5 && S.parts[k].status !== 'unknown'), verify };
}
