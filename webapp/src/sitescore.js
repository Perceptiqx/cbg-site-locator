// screening-7.3b. Three separate outputs:
//   A. strategic site score (weighted parts; cost & margin uses the site's cheapest available route),
//   B. evidence completeness and confidence,
//   C. critical constraints and commercial viability.
// GA residual enters only through the GAIL offtake credit on CGD and cascade routes (gailRoute).
import { PROCUREMENT_WEIGHTS } from './procurement.js';
import { CASCADE_LIMITS } from './delivery-model.js';
import { REASONABLE_ENDEAVOURS_FACTOR, FLOOD_GATE, DOWNSIDE_TEXT, DISPOSAL_INR_T, ECONOMICS_SCALE, GAIL_OFFTAKE, ROUTE_PORTFOLIO, HABITATION_SETBACK, INJECTION_POINT_STATUS, FLOOD_MITIGATION, SITE_SCORE_WEIGHTS, SITE_SCORE_SCALES, LAND_USE_GATE, ROAD_ACCESS_GATE } from './config/model-config.js';
import { MODEL_81_VERSION, activeModelVersion, normaliseRouteWeights, ROUTE_MODES } from './config/scoring-mode.js';
import { setbackGate } from './habitation.js';
import { featureStatus, injectionAccessMultiplier, normaliseInjectionStatus } from './injection-status.js';
import { scaleByPercentiles, assessmentField } from './assessment-field.js';
import { siteWorksInrPerKg, fomCreditInrPerKg, locationCostFields } from './location-cost.js';
import { landUseGate, roadAccessGate, autoFloodPlatform, nearestAllWeatherKm } from './site-gates.js';
export { featureStatus, injectionAccessMultiplier, injectionLeadExtraMonths, normaliseInjectionStatus } from './injection-status.js';
export { landUseGate, roadAccessGate, autoFloodPlatform, nearestAllWeatherKm } from './site-gates.js';
const CASCADE_REACH_KM = CASCADE_LIMITS.maxOneWayKm;
export const SITE_WEIGHTS = {
  economics: SITE_SCORE_WEIGHTS.economics ?? 30,
  offtake: SITE_SCORE_WEIGHTS.offtake ?? 25,
  feedstock: SITE_SCORE_WEIGHTS.feedstock ?? 25,
  water: SITE_SCORE_WEIGHTS.water ?? 12,
  power: SITE_SCORE_WEIGHTS.power ?? 8,
};
// Manual mode without automatic estimates has no route economics.
export const LEGACY_WEIGHTS = { offtake: 35, feedstock: 35, water: 20, power: 10 };
export const PART_NAMES = { economics: 'Location cost', offtake: 'Gas offtake', feedstock: 'Feedstock & land', water: 'Plant water', power: 'Power access' };
export const ROUTE_NAMES = { cascade: 'Cascade', cgd: 'CGD network (DC unit)', trunk: 'Trunk pipeline', interim: 'Interim cascade then pipeline', portfolio: 'Route portfolio' };
export const SCORE_MODEL_VERSION = 'screening-8.5';
export { MODEL_81_VERSION, activeModelVersion, SITE_SCORE_SCALES, SITE_SCORE_WEIGHTS };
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
export const dryDepth = s => s.deepest && (s.monthly?.length ?? 0) >= 6 ? Math.max(s.latest.depth, s.deepest.depth) : s.dry_est ?? s.latest.depth;
export function cleanAI(si) {
  if (!si || typeof si !== 'object') return null;
  return { groundwater_category: normCategory(si.groundwater_category), competing_cash_crops: ['low', 'medium', 'high'].includes(si.competing_cash_crops) ? si.competing_cash_crops : null,
    lease_rate_inr_per_acre_yr: +si.lease_rate_inr_per_acre_yr > 0 ? +si.lease_rate_inr_per_acre_yr : null, source: /^https?:\/\//.test(si.source || '') ? si.source : '' };
}
export const tierOf = score => Number.isFinite(score) ? TIERS.find(([t]) => score >= t)[1] : null;

// Composite of factors; unresolved factors use a 0.5 midpoint and a 0–1 band, and are reported as such.
function composite(factors, spread = 0.1) {
  const v = factors.reduce((s, f) => s + f.weight / 100 * f.value, 0);
  const side = k => factors.reduce((s, f) => s + f.weight / 100 * (f.known === false ? k : clamp(f.value + (k ? spread : -spread))), 0);
  const only = k => factors.reduce((s, f) => s + f.weight / 100 * (f.known === false ? k : f.value), 0);
  return { v: clamp(v), low: clamp(side(0)), high: clamp(side(1)), ulow: clamp(only(0)), uhigh: clamp(only(1)), unresolvedWeight: factors.filter(f => f.known === false).reduce((s, f) => s + f.weight, 0) };
}

const rs = v => `${v < 0 ? '−' : ''}₹${Math.abs(v).toFixed(2)}`;
const fin = Number.isFinite;

/** Route the strategic score is based on: the confirmed route when offtake is confirmed; under Model 8.1 the phased
 * interim path (cascade then pipeline) when reachable; otherwise the GAIL preference order. Custom routeWeights still
 * open the what-if route portfolio. The highest-margin forever-route is kept as `highestMargin` for comparison. */
export function strategicRoute(I) {
  const routes = (I.routes || []).filter(r => fin(r.marginKg));
  const selected = routes.find(r => r.mode === I.deliveryMode);
  if (I.evidence?.offtake && selected) return { best: selected, routes, basis: 'confirmed delivery route' };
  const top = routes.filter(r => r.mode !== 'interim').reduce((b, r) => !b || r.marginKg > b.marginKg ? r : b, null);
  const interim = routes.find(r => r.mode === 'interim' && r.marginKg > 0);
  const m81 = activeModelVersion(I.scoringModel) === MODEL_81_VERSION;
  const customWeights = !!(I.routeWeights && Object.values(I.routeWeights).some(v => +v > 0));
  // Model 8.1 default: cascade to any nearby CGD until injection, then steady pipeline (user 3 Dec 2026).
  if (m81 && interim && I.deliveryMode === 'interim' && !customWeights) {
    return { best: interim, routes, highestMargin: top, basis: 'Model 8.1 phased path: cascade to nearby CGD until pipeline injection (about 6–12 months after COD), then steady injection with no haul. Spur laying, compression pay and offtake credit drive cost; lay duration is not scored as a risk' };
  }
  // What-if portfolio when the user set custom forever-route weights under 8.1.
  if (portfolioOn(I) && customWeights) {
    const P = routePortfolio(I, { routes: routes.filter(r => r.mode !== 'interim') }, offtakeCfg(I));
    if (P) return { best: P.route, routes, highestMargin: top, portfolio: P, basis: portfolioBasis(P) };
  }
  const forever = { routes: routes.filter(r => r.mode !== 'interim') };
  const g = forever.routes.length ? gailRoute(I, forever, offtakeCfg(I)) : null, pick = g && routes.find(r => r.mode === g.mode);
  if (pick) return { best: pick, routes, highestMargin: top, basis: `GAIL route preference (trunk, then CGD, then cascade): ${ROUTE_NAMES[pick.mode] || pick.mode}${g.qualified ? '' : ', none qualifies so the last in the order'}` };
  if (interim) return { best: interim, routes, highestMargin: top, basis: 'Model 8.1 phased path (interim)' };
  if (top) return { best: top, routes, highestMargin: top, basis: 'highest base margin of the three routes' };
  const C = I.economics;
  if (C && fin(C.marginKg)) return { best: { mode: I.deliveryMode || 'cascade', marginKg: C.marginKg, downsideMargin: C.downsideMargin, costKg: C.costKg, deliveryKg: I.deliveryCostKg, feedKg: C.costs?.feedstock, powerKg: C.costs?.power, capitalKg: C.costs?.capital, leadMonths: I.pipelineLeadMonths }, routes: [], basis: 'selected route only' };
  return { best: null, routes: [], basis: 'economics unavailable' };
}

/** GAIL offtake config: under 8.1 residual capacity does not cap credit (GAIL buys wherever demand needs it). */
export function offtakeCfg(I, G = GAIL_OFFTAKE) {
  if (activeModelVersion(I?.scoringModel) !== MODEL_81_VERSION) return G;
  return { ...G, capByGaResidual: G.capByGaResidual81 || [], reachKm: G.reachKm };
}

export { ECONOMICS_SCALE };
/** Model 8.5 Location cost: ₹/kg factors only (p10→100, p90→0). Margins stay for verdict, not the score. */
export function economicsFactors(I, R = strategicRoute(I)) {
  const r = R.best, price = I.priceKg, S = ECONOMICS_SCALE, route = r ? ROUTE_NAMES[r.mode] || r.mode : '';
  const pct = v => r && price > 0 && fin(v) ? v / price : null;
  const f = (label, weight, x, [good, bad], basis, fmt) => fin(x) ? { label, weight, value: lin(x, good, bad), basis: `${basis(x)} ${fmt(good)} scores 100, ${fmt(bad)} scores 0.` } : { label, weight, value: 0.5, known: false, basis: 'Not calculable: unresolved 0.5 midpoint.' };
  const p = v => `${Math.round(v * 100)}%`, kg = v => `₹${v}/kg`;
  const dist = r?.mode === 'cascade' ? (fin(r.distanceKm) ? ` over ${r.distanceKm.toFixed(1)} km weighted road distance` : '') : fin(r?.distanceKm) ? ` with a ${r.distanceKm.toFixed(1)} km spur (₹${(r.worksCr || 0).toFixed(2)} cr works)` : '';
  if (activeModelVersion(I.scoringModel) === MODEL_81_VERSION) {
    const W = SITE_SCORE_WEIGHTS.location_cost || { feedstock: 35, delivery: 30, power: 15, siteWorks: 10, fomCredit: 10 };
    const Sc = SITE_SCORE_SCALES;
    const floodReview = (I.flood && floodGate(I.flood, I.evidence?.flood, FLOOD_GATE, { mitigation: I.floodMitigation === true, inputs: I }).status === 'review');
    const works = siteWorksInrPerKg(I, { roadAccessKm: I.roadAccessKm, floodReview });
    const feed = r?.feedKg ?? I.economics?.costs?.feedstock;
    const gross = fin(r?.deliveryGrossKg) ? r.deliveryGrossKg : fin(r?.deliveryKg) && fin(r?.creditKg) ? r.deliveryKg + r.creditKg : r?.deliveryKg;
    const power = r?.powerKg ?? I.economics?.costs?.power;
    const fom = fomCreditInrPerKg(I);
    const pctScale = (x, band, invert = false) => {
      if (!fin(x) || !band) return { value: 0.5, known: false };
      return scaleByPercentiles(x, band.p10, band.p90, { invert });
    };
    const row = (label, weight, x, band, basis, invert = false) => {
      const s = pctScale(x, band, invert);
      return fin(x) && s.known !== false
        ? { label, weight, value: s.value, basis: `${basis(x)} p10 ₹${band.p10}/kg → 100, p90 ₹${band.p90}/kg → 0.` }
        : { label, weight, value: 0.5, known: false, basis: 'Not calculable: unresolved 0.5 midpoint (never scored as 0).' };
    };
    const fields = locationCostFields(I, works, r);
    const factors = [
      row('Delivered feedstock ₹/kg', W.feedstock, feed, Sc.feedstockInrPerKg, x => `${route}: delivered feedstock ${rs(x)}/kg CBG.`),
      row('Delivery ₹/kg (gross)', W.delivery, gross, Sc.deliveryGrossInrPerKg, x => `${route} gross delivery ${rs(x)}/kg${dist} before GAIL payments.`),
      row('Power ₹/kg', W.power, power, Sc.powerInrPerKg, x => `Energy and demand ${rs(x)}/kg at this route's compression.`),
      row('Site works ₹/kg', W.siteWorks, works.inrPerKg, Sc.siteWorksInrPerKg, x => `Land, approach, water works and flood platform annualised ${rs(x)}/kg.`),
      row('FOM credit ₹/kg', W.fomCredit, fom, Sc.fomCreditInrPerKg, x => `Net FOM income ${rs(x)}/kg (higher is better).`),
    ];
    factors._fields = fields;
    factors._works = works;
    return factors;
  }
  // Legacy 7.3l / earlier: score gross cost-to-serve (before GAIL payments). Payments stay in margin/downside only.
  const gross = fin(r?.deliveryGrossKg) ? r.deliveryGrossKg : fin(r?.deliveryKg) && fin(r?.creditKg) ? r.deliveryKg + r.creditKg : r?.deliveryKg;
  const grossScale = S.deliveryGross || S.delivery;
  return [
    f('Base margin, best route', 35, pct(r?.marginKg), S.margin, x => `${route}: ${rs(r.marginKg)}/kg = ${p(x)} of net price after full cost and annualised capital.`, p),
    f('Downside margin', 15, pct(r?.downsideMargin), S.downside, x => `${rs(r.downsideMargin)}/kg (${p(x)}) at ${DOWNSIDE_TEXT}.`, p),
    f('Delivery cost-to-serve', 20, gross, grossScale, x => `${route} gross delivery ${rs(x)}/kg${dist}${fin(r?.creditKg) && r.creditKg > 0 ? ` (GAIL payments +${rs(r.creditKg)}/kg stay in margin, not here)` : ''}.`, kg),
    f('Feedstock cost', 15, r?.feedKg, S.feedstock, x => `Delivered feedstock ${rs(x)}/kg CBG.`, kg),
    f('Electricity cost', 7, r?.powerKg, S.power, x => `Energy and demand charges ${rs(x)}/kg at this route's compression pressure.`, kg),
    f('Plant and connection capital', 8, r?.capitalKg, S.capital, x => `EPC, land and power connection recovery ${rs(x)}/kg (route works are in delivery).`, kg),
  ];
}

/** Trunk feasibility under Model 8.2: TPD > trunkStandaloneMinTpd is standalone; ≤ needs a cluster partner at the same IP. */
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

/** A route is feasible when its listed point is within reach and its base margin is positive. Under 8.2, trunk also needs standalone TPD or a cluster partner. */
export function routeUsable(I, R, G, mode) {
  const A = I.analysis || {}, dist = { trunk: A.tapoff?.d, cgd: A.cgs?.d }, r = (R.routes || []).find(x => x.mode === mode), reach = G.reachKm[mode];
  const inReach = reach == null || (fin(dist[mode]) && dist[mode] <= reach);
  const marginOk = !R.routes?.length || (r && r.marginKg > 0);
  if (!inReach || !marginOk) return false;
  if (mode === 'trunk' && activeModelVersion(I.scoringModel) === MODEL_81_VERSION) return trunkFeasibility(I, G).ok;
  return true;
}

/** Model 8.1 values every feasible delivery route together. A confirmed delivery route still overrides it. */
export const portfolioOn = I => activeModelVersion(I.scoringModel) === MODEL_81_VERSION && !(I.evidence?.offtake && (I.routes || []).some(r => r.mode === I.deliveryMode));

/** Route portfolio (Model 8.1). Nobody publishes the probability that GAIL or the CGD entity assigns a plant to trunk injection,
 * a CGD DC unit or cascade to a station, so each feasible route gets the user's relative weight (equal by default).
 * Base economics and the GAIL offtake credit are the weighted mean over the feasible routes; the downside margin is the worst of them.
 * When no weighted route is feasible the feasible routes share equally; when none is feasible the last GAIL preference is used. */
export function routePortfolio(I, R, G = GAIL_OFFTAKE) {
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
 * the last route in the order when none qualifies. Model 8.1 returns the route portfolio instead. */
export function gailRoute(I, R = strategicRoute(I), G = offtakeCfg(I)) {
  if (portfolioOn(I) && I.routeWeights) { const P = routePortfolio(I, R, G); if (P) return P.gail; }
  const A = I.analysis || {}, dist = { trunk: A.tapoff?.d, cgd: A.cgs?.d }, byMode = Object.fromEntries((R.routes || []).map(r => [r.mode, r]));
  const usable = mode => routeUsable(I, R, G, mode);
  // Phased interim path: only when the plan/score basis is interim — not merely because an interim row exists.
  if (activeModelVersion(I.scoringModel) === MODEL_81_VERSION && I.deliveryMode === 'interim') {
    const inj = G.routePreference.find(m => m !== 'cascade' && usable(m)) || (usable('cascade') ? 'cascade' : G.routePreference.at(-1));
    return { mode: 'interim', credit: G.credit[inj] ?? 1, ga: null, distanceKm: dist[inj] ?? dist.trunk ?? dist.cgd ?? null, leadMonths: byMode.interim?.leadMonths ?? I.pipelineLeadMonths ?? null, qualified: true };
  }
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

export function offtakeFactors(I, R = strategicRoute(I)) {
  const E = I.evidence || {}, A = I.analysis || {}, G = gailRoute(I, R), mode = E.offtake ? R.best?.mode || I.deliveryMode || 'cascade' : G.mode;
  const m81 = activeModelVersion(I.scoringModel) === MODEL_81_VERSION;
  const quantityKnown = I.offtakeCoverage != null, gaUnknown = !quantityKnown && G.credit == null, share = quantityKnown ? clamp(I.offtakeCoverage) : gaUnknown ? 0.5 : G.credit, arrangement = I.offtakeArrangement || 'none';
  const quantity = arrangement === 'reasonable_endeavours' ? REASONABLE_ENDEAVOURS_FACTOR * share : share;
  const terms = arrangement === 'firm' ? ' under a firm arrangement' : arrangement === 'reasonable_endeavours' ? ` under reasonable endeavours (× ${REASONABLE_ENDEAVOURS_FACTOR})` : '';
  const tap = A.tapoff?.d, cgs = A.cgs?.d;
  const trunkStatus = normaliseInjectionStatus(featureStatus(A.tapoff) ?? I.injectionPointStatusTrunk);
  const cgdStatus = normaliseInjectionStatus(featureStatus(A.cgs) ?? I.injectionPointStatusCgd);
  const trunkMult = injectionAccessMultiplier(trunkStatus), cgdMult = injectionAccessMultiplier(cgdStatus);
  const trunk = fin(tap) ? lin(tap, 1, 25) * trunkMult : 0, cgd = fin(cgs) ? 0.85 * lin(cgs, 2, 40) * cgdMult : 0;
  const PF = G.portfolio, psh = PF?.shares, pipeW = psh ? psh.trunk + psh.cgd : 0;
  const access = PF && pipeW > 0 ? (psh.trunk * trunk + psh.cgd * cgd) / pipeW : Math.max(trunk, cgd);
  const pct0 = v => `${Math.round(v * 100)}%`;
  const gaCtx = A.gaOptions?.length ? A.gaOptions.map(g => `${g.code}${g.own ? ' own' : ''} ${g.residual_tpd ?? g.residual ?? '—'} TPD`).join(', ') : (A.ga ? `${A.ga.code} ${A.ga.residual_tpd ?? A.ga.residual ?? '—'} TPD` : 'no GA data');
  const plan = I.estimates?.inputs?.cascadePlan, stations = (A.cng50 ?? 0) + (fin(A.mother?.d) && A.mother.d <= 50 ? 1 : 0);
  const depth = plan && fin(plan.weightedKm) ? (1 - clamp((plan.shortfallPct || 0) / 100)) * lin(plan.weightedKm, 15, 80) : clamp(stations / 6);
  const months = mode === 'cascade' ? 0 : (E.offtake ? R.best?.leadMonths : G.leadMonths) || I.pipelineLeadMonths || 12;
  // 8.1: cascade from COD; injection assumed online in 6–12 months — score near 100, not a long lay penalty.
  const timing = mode === 'cascade' ? 0.9 : m81 || mode === 'interim' ? clamp(1 - (Math.max(6, months) - 6) / 18) : clamp(1 - (months - 6) / 24);
  const TC = A.tapCluster, clusterKnown = !!TC && fin(tap), combined = (TC?.tpd || 0) + (I.tpd || 0);
  const cluster = !clusterKnown ? 0.5 : tap > 25 ? 0 : TC.plants >= 1 ? (combined >= 20 ? 1 : 0.6) : 0.25;
  const pressure = E.offtake ? 1 : 0.8;
  const nearPlant = A.plant?.d != null && A.plant.d <= 5 && !I.ownPlantId;
  const winningStatus = trunk >= cgd ? trunkStatus : cgdStatus;
  const tapStatusNote = fin(tap) ? ` (status ${trunkStatus}, ×${trunkMult})` : '';
  const cgsStatusNote = fin(cgs) ? ` (status ${cgdStatus}, ×${cgdMult})` : '';
  // Model 8.5: injection distance, route feasible, capacity headroom, interim cascade depth.
  // Assume GAIL injection when in reach; tap-off status is a check only (never a score penalty).
  if (m81) {
    const cfg = offtakeCfg(I);
    const W = SITE_SCORE_WEIGHTS.offtake_factors || { injectionDistance: 60, routeFeasible: 15, capacityHeadroom: 15, interimCascade: 10 };
    const Sc = SITE_SCORE_SCALES;
    const reachTrunk = cfg.reachKm?.trunk ?? 25, reachCgd = cfg.reachKm?.cgd ?? 40;
    const trunkInReach = fin(tap) && tap <= reachTrunk;
    const cgdInReach = fin(cgs) && cgs <= reachCgd;
    const TF = trunkFeasibility(I, cfg);
    const trunkOk = trunkInReach && TF.ok;
    const injFeasible = trunkOk || cgdInReach;
    const injKm = fin(tap) && fin(cgs) ? Math.min(tap, cgs) : fin(tap) ? tap : cgs;
    const injStatus = fin(tap) && (!fin(cgs) || tap <= cgs) ? trunkStatus : cgdStatus;
    const injScale = Sc.injectionKm || { good: 1, bad: 25 };
    const casScale = Sc.cascadeWeightedKm || { good: 15, bad: 80 };
    const injDist = injFeasible && fin(injKm)
      ? lin(injKm, injScale.good, injScale.bad)
      : (plan && fin(plan.weightedKm) ? lin(plan.weightedKm, casScale.good, casScale.bad) : depth);
    const injBasis = injFeasible
      ? `Nearest listed injection ${fin(injKm) ? injKm.toFixed(1) + ' km' : 'not found'} (status ${injStatus} — confirm with PIL/GAIL; not scored). ${injScale.good} km → 100, ${injScale.bad} km → 0.`
      : (plan && fin(plan.weightedKm)
        ? `No injection in reach: cascade weighted ${plan.weightedKm.toFixed(1)} km (${casScale.good}→100, ${casScale.bad}→0).`
        : `No injection in reach: ${stations} CNG/mother stations within 50 km.`);
    // Route feasible: trunk standalone >10 TPD = 1; ≤10 needs cluster; CGD in reach = 1; cascade-only still feasible.
    let routeFeasible = 0.5, routeKnown = false, routeBasis = 'Route feasibility unresolved.';
    if (trunkOk) { routeFeasible = 1; routeKnown = true; routeBasis = TF.text; }
    else if (cgdInReach) { routeFeasible = 1; routeKnown = true; routeBasis = `CGD city gate in reach at ${cgs.toFixed(1)} km.`; }
    else if (trunkInReach && !TF.ok) { routeFeasible = 0; routeKnown = true; routeBasis = TF.text; }
    else if (plan && fin(plan.weightedKm)) { routeFeasible = 1; routeKnown = true; routeBasis = 'Cascade outlets reachable; injection not in reach.'; }
    // Capacity headroom: GA residual ÷ (this TPD + competing); ≥1.5×=100, ≤1.0×=0. Trunk uncapped → 100.
    const ga = gaCapacity(I);
    const competing = (A.tapCluster?.tpd || 0);
    const headScale = Sc.capacityHeadroom || { good: 1.5, bad: 1.0 };
    let headroom = 0.5, headKnown = false, headBasis = 'GA residual capacity unresolved (0.5 midpoint).';
    if (trunkOk) {
      headroom = 1; headKnown = true;
      headBasis = 'Trunk injection uncapped (GOBARdhan cl. 7); capacity headroom scores 100.';
    } else if (ga.residualTpd != null && (I.tpd || 0) > 0) {
      const denom = (I.tpd || 0) + competing;
      const ratio = denom > 0 ? ga.residualTpd / denom : null;
      if (fin(ratio)) {
        // lin(x, good, bad) with good=1.5, bad=1.0 → higher ratio scores higher.
        headroom = lin(ratio, headScale.good, headScale.bad);
        headKnown = true;
        headBasis = `GA residual ${ga.residualTpd.toFixed(2)} TPD ÷ (plant ${I.tpd} + competing ${competing}) = ${ratio.toFixed(2)}×. ${headScale.good}× → 100, ${headScale.bad}× → 0.`;
      }
    }
    const interimKm = plan && fin(plan.weightedKm) ? plan.weightedKm : null;
    const interimVal = fin(interimKm) ? lin(interimKm, casScale.good, casScale.bad) : depth;
    const interimBasis = fin(interimKm)
      ? `Interim cascade volume-weighted ${interimKm.toFixed(1)} km (${casScale.good}→100, ${casScale.bad}→0).`
      : `${stations} operational CNG/mother stations within 50 km; 6 or more scores 100.`;
    return [
      { label: 'Injection distance', weight: W.injectionDistance, value: injDist, basis: injBasis },
      { label: 'Route feasible', weight: W.routeFeasible, value: routeFeasible, known: routeKnown, basis: routeBasis },
      { label: 'Capacity headroom', weight: W.capacityHeadroom, value: headroom, known: headKnown, basis: headBasis },
      { label: 'Interim cascade depth', weight: W.interimCascade, value: interimVal, basis: interimBasis },
    ];
  }
  return [
    { label: 'Pipeline injection access', weight: 30, value: access, basis: `${PF ? `What-if route-weighted mean of trunk ${pct0(psh.trunk)} and CGD ${pct0(psh.cgd)} access. ` : ''}Trunk tap-off ${fin(tap) ? tap.toFixed(1) + ' km' : 'not found'}${tapStatusNote} (1 km scores 100, 25 km scores 0); CGD city gate ${fin(cgs) ? cgs.toFixed(1) + ' km' : 'not found'}${cgsStatusNote} (2 km scores 85, 40 km scores 0). Status multipliers: commissioned 1.0, under construction 0.85, planned/unknown 0.7. ${PF ? 'Weighted' : 'Best of the two'}. Straight-line to listed points; operator acceptance not implied.` },
    { label: 'Cascade market depth', weight: 15, value: depth, basis: plan && fin(plan.weightedKm) ? `${plan.outletsUsed} outlets absorb the output at ${plan.weightedKm.toFixed(1)} km volume-weighted road distance (straight line × ${fin(plan.detour) ? plan.detour.toFixed(2) : '1.35'}, ${plan.detourRouted ? (plan.detourShrink ? 'routed trip shrunk toward 1.35 under 8.1' : 'taken from one routed trip to the nearest station') : 'the default, because no route answered'})${plan.shortfallPct > 0 ? `; ${Math.round(plan.shortfallPct)}% has no outlet within ${CASCADE_REACH_KM} km` : ''}. 15 km scores 100, 80 km scores 0.` : `${stations} operational CNG/mother stations within 50 km; 6 or more scores 100.` },
    { label: 'GAIL offtake quantity', weight: 25, value: quantity, ...(gaUnknown ? { known: false } : {}), basis: quantityKnown ? `${Math.round(share * 100)}% of planned output accepted${terms}${E.offtake ? ' (confirmed)' : ' (entered, unconfirmed)'}.` : `Firm Tripartite Agreement with GAIL as Synchro Operator and payer (GOBARdhan handbook cl. 4.2, 7.1, 8.3.2) — structural handbook credit, not a measured acceptance at this pin. Offtake route: ${ROUTE_NAMES[G.mode] || G.mode}${fin(G.distanceKm) ? ` (${G.distanceKm.toFixed(1)} km)` : ''}${G.ga ? `; CGD-route firm quantity is capped by residual intake in the primary and adjacent GAs (handbook cl. 5.3.1): ${G.ga.gas.length ? G.ga.gas.map(g => `${g.code}${g.own ? ' own' : ''} ${g.tpd} TPD`).join(', ') : 'no GA capacity data'} for a ${G.ga.requestTpd} TPD request` : ''}, ${gaUnknown ? 'credit unresolved (0.5 midpoint)' : `credited ${Math.round(G.credit * 100)}%`}${terms}. Preference ${GAIL_OFFTAKE.routePreference.map(m => ROUTE_NAMES[m] || m).join(' > ')}.` },
    { label: 'Commissioning timing, GAIL route', weight: 10, value: timing, basis: mode === 'cascade' ? 'Cascade can start with plant commissioning, subject to buyer agreement.' : mode === 'interim' ? `Phased path: cascade from COD, pipeline injection assumed in ${months || 9} months${winningStatus === 'planned' ? ` (includes +${INJECTION_POINT_STATUS.plannedLeadExtraMonths} months for planned status)` : ''}. Lay duration is not scored as a risk; 6 months scores 100, 24 months scores 0.` : `${months}-month ${ROUTE_NAMES[mode]} lead time; 6 months scores 100, 30 months scores 0.` },
    { label: 'GAIL cluster potential', weight: 10, value: cluster, known: clusterKnown, basis: !clusterKnown ? 'No listed tap-off or plant data.' : tap > 25 ? 'Nearest tap-off beyond 25 km.' : `${TC.plants} other registered plant(s), ${Math.round(TC.tpd)} TPD, within ${TC.radiusKm} km of the nearest tap-off; with this plant ${Math.round(combined)} TPD (cluster model prefers 2+ plants and 20 TPD or more).${nearPlant ? ' A registered plant is within 5 km of this pin and “Your registered project” is not selected — select it so your own plant is not counted as a neighbour.' : ''} Future DU units near the IP/SV are possible upside, not a capacity gate. Proximity is not approved membership.` },
    { label: 'Pressure and quality requirements', weight: 10, value: pressure, basis: E.offtake ? 'Confirmed with buyer.' : 'Planning prior 80 until buyer confirmation of injection pressure, metering and CBG quality test protocol.' },
  ];
}

/** Model 8.5 feedstock factors (availability/reliability — no ₹/kg). */
export function feedstockFactors85(I, P, F, X, otherFeed = []) {
  const W = SITE_SCORE_WEIGHTS.feedstock_factors || { coverage: 35, irrigation: 25, yield: 15, haulKm: 15, competition: 10 };
  const Sc = SITE_SCORE_SCALES;
  const covScale = Sc.napierCoverage || { good: 2, bad: 1 };
  const yieldScale = Sc.napierYieldTAcre || { good: 160, bad: 90 };
  const haulScale = Sc.haulRoadKm || { good: 8, bad: 30 };
  const compScale = Sc.competitionShare || { good: 0, bad: 0.4 };
  const napierW = F.napierFraction > 0 ? 1 : 0;
  const coverage = fin(P.coverage) ? lin(P.coverage, covScale.good, covScale.bad) : 0.5;
  // Irrigation reliability: canal / GW category / rainfall (8.3 water stress as proxy when mapped).
  const G = X.groundwater || {};
  const canal = I.irrigationSource === 'canal' || (I.canalMonths || []).length >= 4;
  const irr = canal ? 1
    : (G.category && G.category !== 'unknown' && fin(G.stress) ? G.stress
      : (fin(P.criteria?.irrigation) ? P.criteria.irrigation : 0.5));
  const irrKnown = canal || (G.category && G.category !== 'unknown') || fin(P.criteria?.irrigation);
  // Yield: 150 × water × soil (0.8–1.1) × 1.05 if canal; score 90→0, 160→100.
  const waterF = fin(P.averageWater) ? P.averageWater : (fin(G.stress) ? G.stress : 0.85);
  const soilF = fin(I.soilFactor) ? clamp(I.soilFactor, 0.8, 1.1)
    : (fin(X.weather && I.estimates?.records?.napierYield) ? 1 : 1);
  const ph = I.soilPh ?? X.inputs?.soilPh;
  const soilFromPh = fin(ph) ? clamp(0.8 + (Math.min(7.5, Math.max(5.5, ph)) - 5.5) / 2 * 0.3, 0.8, 1.1) : soilF;
  const yieldT = fin(P.yieldT) ? P.yieldT : 150 * waterF * soilFromPh * (canal ? 1.05 : 1);
  const yieldScore = lin(yieldT, yieldScale.good, yieldScale.bad);
  const haulKm = fin(P.averageRoadKm) ? P.averageRoadKm : null;
  const haulScore = fin(haulKm) ? lin(haulKm, haulScale.good, haulScale.bad) : 0.5;
  const compPct = fin(I.competingByFeed?.napier) ? I.competingByFeed.napier / 100
    : (fin(I.competingSupplyPct) ? I.competingSupplyPct / 100 : (fin(P.competitionShare) ? P.competitionShare : null));
  const compScore = fin(compPct) ? lin(compPct, compScale.good, compScale.bad) : 0.5;
  const rows = [];
  if (napierW) {
    rows.push(
      { label: 'Napier coverage ×', weight: W.coverage, value: fin(P.coverage) ? coverage : 0.5, known: fin(P.coverage), basis: fin(P.coverage) ? `${P.coverage.toFixed(2)}× screened Napier within ${P.radius} km (${covScale.good}× → 100, ${covScale.bad}× → 0).` : 'Coverage unresolved.' },
      { label: 'Irrigation reliability', weight: W.irrigation, value: irr, known: irrKnown, basis: canal ? 'Canal-backed months ≥ 4 → 100.' : `GW category ${G.category || 'unknown'} / rainfall proxy; safe .8 … saline .15.` },
      { label: 'Napier yield', weight: W.yield, value: yieldScore, basis: `${yieldT.toFixed(0)} t/acre/yr (150 × water × soil${canal ? ' × 1.05 canal' : ''}); ${yieldScale.bad} → 0, ${yieldScale.good} → 100.` },
      { label: 'Average haul road km', weight: W.haulKm, value: fin(haulKm) ? haulScore : 0.5, known: fin(haulKm), basis: fin(haulKm) ? `${haulKm.toFixed(1)} km cost-weighted farm-to-plant (${haulScale.good} → 100, ${haulScale.bad} → 0).` : 'Haul km unresolved.' },
      { label: 'Competition share', weight: W.competition, value: fin(compPct) ? compScore : 0.5, known: fin(compPct), basis: fin(compPct) ? `${Math.round(compPct * 100)}% overlapping registered-plant demand (${compScale.good * 100}% → 100, ${compScale.bad * 100}% → 0).` : 'Competition unresolved.' },
    );
  }
  // Re-weight other feeds into remaining share so Napier factors keep their relative weights.
  const otherShare = otherFeed.reduce((s, o) => s + o.weight, 0);
  if (otherShare > 0 && !napierW) return otherFeed;
  return rows.length ? rows : otherFeed;
}

/** Model 8.5 power: route km 60% + voltage suitability 40%. */
export function powerFactors85(I, X) {
  const W = SITE_SCORE_WEIGHTS.power_factors || { routeKm: 60, voltage: 40 };
  const Sc = SITE_SCORE_SCALES.powerRouteKm || { good: 1, bad: 15 };
  const d = X.power?.lead?.d ?? X.power?.routeKm ?? I.connectionKm;
  const unknown = X.power?.status === 'unknown' || !fin(d);
  const kmScore = unknown ? 0.5 : lin(d, Sc.good, Sc.bad);
  const kv = X.power?.lead?.voltageKv ?? X.power?.option?.kv ?? null;
  const kva = I.basisNeeds?.kva ?? I.estimates?.load?.contractedKva ?? I.contractedKva ?? (I.tpd || 15) * 130;
  const mva = kva / 1000;
  let volt = 0.5, voltKnown = false, voltBasis = 'Voltage suitability unresolved.';
  if (fin(kv)) {
    voltKnown = true;
    if (mva > 1.5) {
      volt = kv >= 33 ? 1 : kv >= 11 ? 0.5 : 0.2;
      voltBasis = `${kv} kV for ${(mva).toFixed(2)} MVA load (>1.5 MVA): 33 kV → 100, 11 kV only → 50.`;
    } else {
      volt = kv >= 11 ? 1 : 0.4;
      voltBasis = `${kv} kV for ${(mva).toFixed(2)} MVA load (≤1.5 MVA): 11/33 kV suitable → 100.`;
    }
  }
  return [
    { label: 'Route km to 11/33 kV', weight: W.routeKm, value: kmScore, known: !unknown, basis: unknown ? 'No eligible voltage-tagged substation or line mapped.' : `${X.power?.lead?.name || 'Mapped asset'}${kv ? `, ${kv} kV` : ''} at ${d.toFixed(1)} km (${Sc.good} → 100, ${Sc.bad} → 0).` },
    { label: 'Voltage suitability', weight: W.voltage, value: volt, known: voltKnown, basis: voltBasis },
  ];
}

export function siteScore(I) {
  const parts = {}, gates = [], caps = [], E = I.evidence || {}, X = I.estimates;
  const weights = X ? SITE_WEIGHTS : LEGACY_WEIGHTS;
  let strategy = null;
  if (X) {
    const R = strategicRoute(I), best = R.best;
    strategy = { bestRoute: best?.mode || null, highestMarginRoute: R.highestMargin?.mode || null, highestMarginKg: R.highestMargin?.marginKg ?? null, basis: R.basis, selectedRoute: I.deliveryMode || null, priceKg: I.priceKg, routes: R.routes, portfolio: R.portfolio ? { members: R.portfolio.members, shares: R.portfolio.shares, feasible: R.portfolio.feasible, basis: R.portfolio.basis, baseMarginKg: best.marginKg, downsideMarginKg: best.downsideMargin, spread: best.spread, route: best } : null };
    const m81 = activeModelVersion(I.scoringModel) === MODEL_81_VERSION;
    const ef = economicsFactors(I, R), ec = composite(ef, 0.08);
    parts.economics = { v: ec.v, low: ec.low, high: ec.high, ulow: ec.ulow, uhigh: ec.uhigh, unresolvedWeight: ec.unresolvedWeight, status: best ? (I.economics?.complete ? 'confirmed' : 'modelled') : 'unknown', factors: ef,
      fields: ef._fields || null,
      short: best ? `${ROUTE_NAMES[best.mode] || best.mode}: feedstock/delivery/power/site-works/FOM ₹/kg` : 'Route economics unavailable',
      note: m81
        ? `Model 8.5 Location cost on the basis route (${R.basis}${best && I.deliveryMode && best.mode !== I.deliveryMode ? `; your plan uses ${ROUTE_NAMES[I.deliveryMode] || I.deliveryMode}` : ''}): feedstock 35%, delivery gross 30%, power 15%, site works 10%, FOM credit 10%. ₹/kg only here — margins are for the verdict, not the score.`
        : `Full delivered cost on the best route (${R.basis}${best && I.deliveryMode && best.mode !== I.deliveryMode ? `; your plan uses ${ROUTE_NAMES[I.deliveryMode] || I.deliveryMode}` : ''}). Base margin 35%, downside 15%, delivery 20%, feedstock 15%, electricity 7%, plant capital 8%. Each element is scored against a fixed ₹/kg benchmark, so a ₹3/kg route saving moves the score even when gas price is high.` };
    const factors = offtakeFactors(I, R), c = composite(factors);
    const zero = I.offtakeCoverage === 0 && E.offtake;
    parts.offtake = { gail: gailRoute(I, R), v: zero ? 0 : c.v, low: zero ? 0 : c.low, high: zero ? 0 : c.high, ulow: zero ? 0 : c.ulow, uhigh: zero ? 0 : c.uhigh, unresolvedWeight: zero ? 0 : c.unresolvedWeight, status: E.offtake ? 'confirmed' : 'modelled', factors,
      short: `${fin(I.analysis?.tapoff?.d) ? `Tap-off ${I.analysis.tapoff.d.toFixed(1)} km · ` : ''}${I.offtakeCoverage != null ? `${Math.round(clamp(I.offtakeCoverage) * 100)}% quantity accepted` : `GAIL via ${ROUTE_NAMES[gailRoute(I, R).mode] || gailRoute(I, R).mode}`}`,
      note: m81
        ? 'Model 8.5 offtake: injection distance 60%, route feasible 15%, capacity headroom 15%, interim cascade depth 10%. Tap-off status is a check, not a penalty. Delivery ₹/kg is scored only in Location cost.'
        : 'Pipeline injection access 30%, GAIL offtake quantity 25%, cascade market depth 15%, timing 10%, GAIL cluster potential 10%, pressure/quality 10%. Delivery cost is scored in Cost & margin. Confirmed zero acceptance scores zero. GA residual caps the GAIL credit on CGD and cascade routes only.' };
    const P = X.procurement?.selected, F = X.feedstock;
    if (P && F) {
      const share = F.unresolvedShare || 0;
      const landUnresolved = m81 && X.coverage && !X.coverage.land, landW = landUnresolved ? F.napierFraction * PROCUREMENT_WEIGHTS.land : 0;
      const otherFeed = (F.others || []).map(o => ({ label: o.name, weight: Math.round(o.share * 100), value: o.quantified ? clamp(o.coverage) : 0.5, known: o.quantified, basis: o.auto ? `${o.coverage.toFixed(2)}× estimated supply / requirement (mapped goshalas and dairy farms; herd, collectable and supplied shares are planning priors; unmapped sites would add)` : o.quantified ? `${o.coverage.toFixed(2)}× entered supply / requirement` : 'No quantified surplus: unresolved' }));
      const feedFactors = m81
        ? feedstockFactors85(I, P, F, X, otherFeed)
        : [...Object.entries(PROCUREMENT_WEIGHTS).map(([k, w]) => ({ label: `Napier ${k}`, weight: Math.round(w * F.napierFraction), value: P.criteria[k], basis: `Procurement criterion; weight ${w}% of the Napier share` })), ...otherFeed];
      const feedComp = m81 ? composite(feedFactors) : null;
      const feedV = m81 ? feedComp.v : F.value, feedLow = m81 ? feedComp.low : F.low, feedHigh = m81 ? feedComp.high : F.high;
      parts.feedstock = {
        v: feedV, low: feedLow, high: feedHigh,
        ulow: clamp(landUnresolved ? Math.min(feedV - 0.5, F.low, feedLow) : feedV - share * 0.5),
        uhigh: clamp(landUnresolved ? Math.max(feedV + 0.5, F.high, feedHigh) : feedV + share * 0.5),
        unresolvedWeight: Math.min(100, Math.round(share * 100 + landW)), status: E.feedstock ? 'confirmed' : share >= 0.5 || !P.observed ? 'unknown' : 'modelled',
        short: `₹${Math.round(P.deliveredPerT)}/t delivered; ${P.coverage.toFixed(1)}× screened Napier supply`,
        factors: feedFactors,
        note: m81
          ? 'Model 8.5 feedstock: Napier coverage × 35%, irrigation reliability 25%, yield 15%, average haul road km 15%, competition share 10%. Delivered ₹/t is scored only in Location cost.'
          : `Napier: land 25%, irrigation 25%, delivered-cost affordability 20%, haul 15%, seasonality 10%, evidence 5%, multiplied by supply and water bottlenecks and capped by evidence (${Math.round(P.landEvidenceCap * 100)}). Other feedstocks are weighted by gas share; unquantified supply is unresolved, not zero. Gross agricultural acreage alone cannot score highly.`,
      };
    }
    const W = X.water;
    parts.water = { v: W.value, low: W.low, high: W.high, ulow: W.ulow ?? W.value, uhigh: W.uhigh ?? W.value, unresolvedWeight: W.unresolvedWeight || 0, status: W.status, factors: W.factors, short: W.status === 'confirmed' ? 'Tested supply / demand' : `Regional groundwater; ${X.groundwater.n} wells`, note: `Extraction category 40%, dry-season depth 25%, trend 15%, demand vs assessed unused resource 20%. ${W.quality} Monitoring levels do not establish bore depth, discharge or drilling success.` };
    if (m81) {
      const pf = powerFactors85(I, X);
      const pc = composite(pf);
      parts.power = { v: pc.v, low: pc.low, high: pc.high, ulow: pc.ulow, uhigh: pc.uhigh, unresolvedWeight: pc.unresolvedWeight, status: X.power.status || 'modelled', factors: pf, short: X.power.lead ? `${X.power.lead.name}, ${X.power.lead.voltageKv} kV, ${X.power.lead.d.toFixed(1)} km` : 'Power access unresolved', note: 'Model 8.5 power: route km to 11/33 kV 60%, voltage suitability 40%. Power ₹/kg is scored only in Location cost.' };
    } else {
      parts.power = { v: X.power.value, low: X.power.low, high: X.power.high, ulow: X.power.status === 'unknown' ? X.power.low : X.power.value, uhigh: X.power.status === 'unknown' ? X.power.high : X.power.value, unresolvedWeight: X.power.status === 'unknown' ? 100 : 0, status: X.power.status || 'modelled', factors: X.power.factors, short: X.power.lead ? `${X.power.lead.name}, ${X.power.lead.voltageKv} kV, ${X.power.lead.d.toFixed(1)} km` : 'Power access unresolved', note: X.power.note };
    }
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
    const cfg = { km: I.setbackKm ?? HABITATION_SETBACK.km, regulatoryKm: I.regulatorySetbackKm ?? HABITATION_SETBACK.regulatoryKm };
    const H = I.habitation || { km: I.villageKm, basis: I.setbackBasis || null };
    gates.push(setbackGate(H, cfg, E.setback));
  }
  if (I.mixValid === false) gates.push({ ok: false, text: 'Feedstock gas shares must total 100% before comparing feasibility or profit.' });
  if (E.feedstock && !(I.feedCoverage >= 1)) gates.push({ ok: false, text: 'Entered feedstock supply does not cover the planned recipe after reserve.' });
  if (E.offtake && !(I.offtakeCoverage >= 1)) gates.push({ ok: false, text: I.offtakeCoverage === 0 ? 'Confirmed buyer acceptance is zero.' : 'Entered buyer acceptance does not cover full planned output.' });
  if ((!X || E.water) && I.waterSupplyM3Day >= 0 && I.waterSupplyM3Day < I.waterM3Day && (I.waterSupplyM3Day > 0 || E.water)) gates.push({ ok: false, text: 'Entered plant water supply is below demand.' });
  const floodG = floodGate(I.flood, E.flood, FLOOD_GATE, { mitigation: I.floodMitigation === true, inputs: I });
  gates.push(floodG);
  // Model 8.5: auto platform when flood is review/fail unless HFL marked safe (capex flows through Site works).
  const platform = autoFloodPlatform(I, floodG);
  if (platform.auto || (platform.floodMitigation && floodG.status !== 'pass')) {
    I._autoFloodPlatform = platform;
  }
  gates.push(landUseGate(I, I.land || I.estimates?.land || null));
  gates.push(roadAccessGate(I, I.osm || null));
  if (E.protected === 'fail' || E.title === 'fail') gates.push({ ok: false, kind: 'title', text: 'An entered land-title or protected-area check fails.' });
  const have = Object.keys(parts).length, of = Object.keys(weights).length;
  const weighted = side => Object.entries(parts).reduce((s, [k, p]) => s + weights[k] * (side ? (p[side] ?? clamp(p.v + (side === 'low' ? -0.12 : 0.12))) : p.v), 0);
  const raw = have ? Math.round(weighted()) : null;
  const score = have === of ? raw : null;
  const range = have === of ? [Math.min(raw, Math.round(weighted('low'))), Math.max(raw, Math.round(weighted('high')))] : null;
  // Range from unresolved inputs alone: known parts at their value, unresolved parts at their bounds.
  const unresolvedRange = have === of ? [0, 1].map(end => Math.round(Object.entries(parts).reduce((s, [k, p]) => s + weights[k] * ((end ? p.uhigh : p.ulow) ?? p.v), 0))) : null;
  const unresolved = Object.keys(parts).filter(k => parts[k].status === 'unknown' || (parts[k].unresolvedWeight || 0) >= 30);
  const unresolvedPoints = Object.entries(parts).reduce((s, [k, p]) => s + weights[k] * (p.unresolvedWeight || 0) / 100, 0);
  return { score, range, unresolvedRange, unresolvedPoints: Math.round(unresolvedPoints), tierChangePossible: unresolvedRange ? tierOf(unresolvedRange[0]) !== tierOf(unresolvedRange[1]) : null, provisional: raw, raw, parts, gates, caps, have, of, weights, strategy, ai: !!X?.coverage.ai, modelVersion: activeModelVersion(I.scoringModel), unresolved };
}

// Flood gate: screening data can fail or flag a site for review but never passes it without both metrics.
// A field check ('pass' / 'fail') overrides the screen; both are shown.
// Model 8.4: FAIL only on official observed polygons (precision official + sourceMapId), pin occurrence > fail %,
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
  // Model 8.4: FOM income is a strength, never a constraint. Disposal shortfall stays material without income wording.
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
  if (activeModelVersion(I.scoringModel) === MODEL_81_VERSION) {
    const TF = trunkFeasibility(I, offtakeCfg(I));
    if (TF.mode === 'needs_cluster_partner') flags.push({ kind: 'info', text: TF.text });
    else if (TF.capacityFlag === 'IP capacity unconfirmed') flags.push({ kind: 'info', text: 'IP capacity unconfirmed: no published intake limit at this tap-off; not scored as a penalty.' });
    else if (TF.capacityFlag) flags.push({ kind: 'info', text: TF.capacityFlag });
    const A = I.analysis || {}, nearPlant = A.plant?.d != null && A.plant.d <= 5 && !I.ownPlantId;
    if (nearPlant) flags.push({ kind: 'info', text: 'A registered plant is within 5 km of this pin and “Your registered project” is not selected — select it so your own plant is not counted as a neighbour.' });
  }
  return flags;
}

/** Plain-language feasibility for first-time investors (Model 8.4.1). Score ranks sites; this verdict decides. */
export function feasibilityVerdict(S, I, extra = {}) {
  const C = basisEconomicsView(S, I);
  const P = I.estimates?.procurement?.selected;
  // Screening Napier coverage (available ÷ need). sourcedT is capped at requiredT so it cannot show surplus.
  const coverage = P && fin(P.coverage) ? P.coverage : (fin(I.feedCoverage) ? I.feedCoverage : null);
  const gates = S.gates || [];
  const gateFail = gates.some(g => g.ok === false || g.status === 'fail');
  const gateReview = gates.some(g => g.status === 'review' || g.ok == null);
  const baseOk = fin(C?.marginKg) && C.marginKg > 0;
  const downOk = fin(C?.downsideMargin) && C.downsideMargin > 0;
  const powerKm = I.estimates?.power?.lead?.d ?? I.connectionKm;
  const powerFar = fin(powerKm) && powerKm > 10;
  const A = I.analysis || {};
  const tap = A.tapoff?.d, cgs = A.cgs?.d;
  const injKm = fin(tap) && fin(cgs) ? Math.min(tap, cgs) : fin(tap) ? tap : cgs;

  let outcome = 'FEASIBLE WITH CONDITIONS', tone = 'amber';
  if (gateFail || (fin(C?.marginKg) && C.marginKg <= 0) || (coverage != null && coverage < 1)) {
    outcome = 'NOT FEASIBLE'; tone = 'red';
  } else if (!gateReview && baseOk && downOk && (coverage == null || coverage >= 1.5) && !powerFar) {
    outcome = 'FEASIBLE'; tone = 'green';
  }

  const why = [];
  if (fin(injKm)) why.push(`GAIL injection point ${injKm.toFixed(1)} km away`);
  else if (fin(A.cng?.d)) why.push(`Nearest CNG outlet ${A.cng.d.toFixed(1)} km away (cascade)`);
  if (coverage != null) why.push(`Napier land for ${coverage.toFixed(1)}× your need within ${P?.radius ?? 25} km`);
  if (fin(C?.marginKg)) why.push(`Profit ₹${C.marginKg.toFixed(0)}/kg after all costs`);
  if (fin(C?.upfrontCr)) why.push(`Plant investment about ₹${C.upfrontCr.toFixed(0)} crore`);
  if (why.length < 3 && fin(powerKm)) why.push(`Power connection about ${powerKm.toFixed(1)} km`);
  while (why.length > 3) why.pop();

  const conditions = [];
  if (outcome === 'FEASIBLE WITH CONDITIONS') {
    for (const g of gates.filter(g => g.status === 'review' || g.ok == null)) {
      if (g.kind === 'flood') {
        const mit = FLOOD_MITIGATION, lakh = Math.round((mit.platformRaiseM * mit.plantFootprintAcres * mit.fillLakhPerAcreMetre));
        conditions.push(`Flood: get the highest flood level from the local revenue office; if the plot is under ${mit.platformRaiseM} m above it, budget about ₹${lakh} lakh to raise the platform.`);
      } else if (g.kind === 'setback') conditions.push('Village setback: confirm the nearest habitation boundary on the ground and keep the plant beyond 1.5 km.');
      else conditions.push((g.text || 'Confirm the open site check.').replace(/\bHAND\b/gi, 'height above drainage').replace(/\bRSS\b/g, 'combined stress'));
    }
    if (fin(C?.downsideMargin) && C.downsideMargin <= 0) conditions.push(`Downside profit is negative (₹${C.downsideMargin.toFixed(2)}/kg). Lock gas price, Napier contracts and power tariff before committing.`);
    if (coverage != null && coverage >= 1 && coverage < 1.5) conditions.push(`Napier coverage is ${coverage.toFixed(1)}× — thin. Sign farmer agreements for more acres inside ${P?.radius ?? 25} km, or shrink plant size.`);
    if (powerFar) conditions.push(`Nearest mapped substation/line is ${powerKm.toFixed(1)} km. Get a DISCOM feasibility letter for route, voltage and cost.`);
  }

  const nextChecks = [
    'Confirm tap-off status and connection date with PIL/GAIL',
    'Get an EPC quote for the plant',
    'Sign Napier farmer / lease agreements for the acreage you need',
    'Ask the DISCOM for a feasibility letter',
    'Verify land title and boundaries',
  ];

  const annualKg = C?.annualKg;
  // Payback = investment ÷ yearly cash BEFORE capital recovery; also show after capital recovery.
  const yearlyCashCr = fin(C?.annualCash) ? C.annualCash / 1e7
    : (fin(C?.cashOperatingKg) && fin(C?.priceKg) && fin(annualKg)
      ? (C.priceKg - C.cashOperatingKg - (C.financingKg || 0)) * annualKg / 1e7 : null);
  const yearlyProfitCr = fin(C?.marginKg) && fin(annualKg) ? C.marginKg * annualKg / 1e7 : null;
  const paybackCash = fin(C?.upfrontCr) && yearlyCashCr > 0 ? C.upfrontCr / yearlyCashCr : null;
  const paybackAfterCapital = fin(C?.upfrontCr) && yearlyProfitCr > 0 ? C.upfrontCr / yearlyProfitCr : null;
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
    paybackAfterCapitalYears: paybackAfterCapital,
    injectionKm: injKm ?? null,
    napierCoverage: coverage,
    waterDepthM: fin(waterM) ? waterM : null,
    substationKm: fin(powerKm) ? powerKm : null,
  };

  const headline = outcome === 'FEASIBLE' ? 'Feasible'
    : outcome === 'NOT FEASIBLE' ? 'Not feasible'
    : 'Feasible with conditions';
  const summary = outcome === 'FEASIBLE'
    ? 'On the modelled injection case, profit stays positive in the base and downside, feedstock coverage is solid, and no hard site gate fails.'
    : outcome === 'NOT FEASIBLE'
      ? 'A hard gate fails, base profit is not positive, or Napier coverage is below 1× — do not proceed on current evidence.'
      : 'The site can work if the open conditions below are closed. Score is for ranking sites only.';

  return { outcome, headline, tone, why, conditions, nextChecks, keyNumbers, coverage, gateFail, gateReview, summary };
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
  // Model 8.4.1: first-screen verdict is FEASIBLE / WITH CONDITIONS / NOT FEASIBLE; score remains for ranking.
  const title = FV.headline, tone = FV.tone, summary = FV.summary, investigate = FV.outcome;
  const routeQuote = basisRoute === 'portfolio' ? 'delivery-route' : ROUTE_NAMES[basisRoute] || 'delivery';
  const verify = [
    { k: 'tapoff', bad: true, text: 'Confirm tap-off status and connection date with PIL/GAIL.' },
    ...(I.estimates ? [{ k: 'economics', bad: !(I.economics?.complete), text: `Get EPC, feedstock and ${routeQuote} quotations; Location cost uses planning values until quotes are entered.` }] : []),
    { k: 'offtake', bad: !E.offtake, text: 'Confirm full quantity, delivery point, pressure, quality and commercial terms in writing. GA residual is contextual only.' },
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
