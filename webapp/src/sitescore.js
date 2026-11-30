// screening-7.3b. Three separate outputs:
//   A. strategic site score (weighted parts; cost & margin uses the site's cheapest available route),
//   B. evidence completeness and confidence,
//   C. critical constraints and commercial viability.
// GA residual enters only through the GAIL offtake credit on CGD and cascade routes (gailRoute).
import { PROCUREMENT_WEIGHTS } from './procurement.js';
import { CASCADE_LIMITS } from './delivery-model.js';
import { REASONABLE_ENDEAVOURS_FACTOR, FLOOD_GATE, DOWNSIDE_TEXT, DISPOSAL_INR_T, ECONOMICS_SCALE, GAIL_OFFTAKE } from './config/model-config.js';
const CASCADE_REACH_KM = CASCADE_LIMITS.maxOneWayKm;
export const SITE_WEIGHTS = { economics: 30, offtake: 25, feedstock: 25, water: 12, power: 8 };
// Manual mode without automatic estimates has no route economics.
export const LEGACY_WEIGHTS = { offtake: 35, feedstock: 35, water: 20, power: 10 };
export const PART_NAMES = { economics: 'Cost & margin', offtake: 'Gas offtake & route access', feedstock: 'Feedstock & land', water: 'Plant water', power: 'Power access' };
export const ROUTE_NAMES = { cascade: 'Cascade', cgd: 'CGD network (DC unit)', trunk: 'Trunk pipeline', interim: 'Interim cascade then pipeline' };
export const SCORE_MODEL_VERSION = 'screening-7.3k';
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

/** Route the strategic score is based on: the confirmed route when offtake is confirmed, otherwise the GAIL route
 * (trunk, then CGD DC unit, then cascade, first within reach with a positive margin), the same route that earns the
 * offtake credit. The highest-margin route is kept as `highestMargin` for comparison. Each route carries its own full economics. */
export function strategicRoute(I) {
  const routes = (I.routes || []).filter(r => fin(r.marginKg));
  const selected = routes.find(r => r.mode === I.deliveryMode);
  if (I.evidence?.offtake && selected) return { best: selected, routes, basis: 'confirmed delivery route' };
  const top = routes.reduce((b, r) => !b || r.marginKg > b.marginKg ? r : b, null);
  // The same route that earns the GAIL offtake credit is the route that is costed: trunk, then CGD DC unit, then cascade.
  const g = routes.length ? gailRoute(I, { routes }, GAIL_OFFTAKE) : null, pick = g && routes.find(r => r.mode === g.mode);
  if (pick) return { best: pick, routes, highestMargin: top, basis: `GAIL route preference (trunk, then CGD, then cascade): ${ROUTE_NAMES[pick.mode] || pick.mode}${g.qualified ? '' : ', none qualifies so the last in the order'}` };
  if (top) return { best: top, routes, highestMargin: top, basis: 'highest base margin of the three routes' };
  const C = I.economics;
  if (C && fin(C.marginKg)) return { best: { mode: I.deliveryMode || 'cascade', marginKg: C.marginKg, downsideMargin: C.downsideMargin, costKg: C.costKg, deliveryKg: I.deliveryCostKg, feedKg: C.costs?.feedstock, powerKg: C.costs?.power, capitalKg: C.costs?.capital, leadMonths: I.pipelineLeadMonths }, routes: [], basis: 'selected route only' };
  return { best: null, routes: [], basis: 'economics unavailable' };
}

export { ECONOMICS_SCALE };
export function economicsFactors(I, R = strategicRoute(I)) {
  const r = R.best, price = I.priceKg, S = ECONOMICS_SCALE, route = r ? ROUTE_NAMES[r.mode] || r.mode : '';
  const pct = v => r && price > 0 && fin(v) ? v / price : null;
  const f = (label, weight, x, [good, bad], basis, fmt) => fin(x) ? { label, weight, value: lin(x, good, bad), basis: `${basis(x)} ${fmt(good)} scores 100, ${fmt(bad)} scores 0.` } : { label, weight, value: 0.5, known: false, basis: 'Not calculable: unresolved 0.5 midpoint.' };
  const p = v => `${Math.round(v * 100)}%`, kg = v => `₹${v}/kg`;
  const dist = r?.mode === 'cascade' ? (fin(r.distanceKm) ? ` over ${r.distanceKm.toFixed(1)} km weighted road distance` : '') : fin(r?.distanceKm) ? ` with a ${r.distanceKm.toFixed(1)} km spur (₹${(r.worksCr || 0).toFixed(2)} cr works)` : '';
  return [
    f('Base margin, best route', 35, pct(r?.marginKg), S.margin, x => `${route}: ${rs(r.marginKg)}/kg = ${p(x)} of net price after full cost and annualised capital.`, p),
    f('Downside margin', 15, pct(r?.downsideMargin), S.downside, x => `${rs(r.downsideMargin)}/kg (${p(x)}) at ${DOWNSIDE_TEXT}.`, p),
    f('Delivery cost-to-serve', 20, r?.deliveryKg, S.delivery, x => `${route} delivery ${rs(x)}/kg${dist}.`, kg),
    f('Feedstock cost', 15, r?.feedKg, S.feedstock, x => `Delivered feedstock ${rs(x)}/kg CBG.`, kg),
    f('Electricity cost', 7, r?.powerKg, S.power, x => `Energy and demand charges ${rs(x)}/kg at this route's compression pressure.`, kg),
    f('Plant and connection capital', 8, r?.capitalKg, S.capital, x => `EPC, land and power connection recovery ${rs(x)}/kg (route works are in delivery).`, kg),
  ];
}

/** GAIL offtake route: the first route in the preference order that is within reach and has a positive base margin;
 * the last route in the order when none qualifies. */
export function gailRoute(I, R = strategicRoute(I), G = GAIL_OFFTAKE) {
  const A = I.analysis || {}, dist = { trunk: A.tapoff?.d, cgd: A.cgs?.d }, byMode = Object.fromEntries((R.routes || []).map(r => [r.mode, r]));
  const usable = mode => {
    const reach = G.reachKm[mode], r = byMode[mode];
    return (reach == null || (fin(dist[mode]) && dist[mode] <= reach)) && (!R.routes?.length || (r && r.marginKg > 0));
  };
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
  const quantityKnown = I.offtakeCoverage != null, gaUnknown = !quantityKnown && G.credit == null, share = quantityKnown ? clamp(I.offtakeCoverage) : gaUnknown ? 0.5 : G.credit, arrangement = I.offtakeArrangement || 'none';
  const quantity = arrangement === 'reasonable_endeavours' ? REASONABLE_ENDEAVOURS_FACTOR * share : share;
  const terms = arrangement === 'firm' ? ' under a firm arrangement' : arrangement === 'reasonable_endeavours' ? ` under reasonable endeavours (× ${REASONABLE_ENDEAVOURS_FACTOR})` : '';
  const tap = A.tapoff?.d, cgs = A.cgs?.d, trunk = fin(tap) ? lin(tap, 1, 25) : 0, cgd = fin(cgs) ? 0.85 * lin(cgs, 2, 40) : 0;
  const plan = I.estimates?.inputs?.cascadePlan, stations = (A.cng50 ?? 0) + (fin(A.mother?.d) && A.mother.d <= 50 ? 1 : 0);
  const depth = plan && fin(plan.weightedKm) ? (1 - clamp((plan.shortfallPct || 0) / 100)) * lin(plan.weightedKm, 15, 80) : clamp(stations / 6);
  const months = mode === 'cascade' ? 0 : (E.offtake ? R.best?.leadMonths : G.leadMonths) || I.pipelineLeadMonths || 12;
  const timing = mode === 'cascade' ? 0.9 : clamp(1 - (months - 6) / 24);
  const TC = A.tapCluster, clusterKnown = !!TC && fin(tap), combined = (TC?.tpd || 0) + (I.tpd || 0);
  const cluster = !clusterKnown ? 0.5 : tap > 25 ? 0 : TC.plants >= 1 ? (combined >= 20 ? 1 : 0.6) : 0.25;
  const pressure = E.offtake ? 1 : 0.8;
  return [
    { label: 'Pipeline injection access', weight: 30, value: Math.max(trunk, cgd), basis: `Trunk tap-off ${fin(tap) ? tap.toFixed(1) + ' km' : 'not found'} (1 km scores 100, 25 km scores 0); CGD city gate ${fin(cgs) ? cgs.toFixed(1) + ' km' : 'not found'} (2 km scores 85, 40 km scores 0; CGD volume is limited by local demand). Best of the two. Straight-line to listed points; operator acceptance not implied.` },
    { label: 'Cascade market depth', weight: 15, value: depth, basis: plan && fin(plan.weightedKm) ? `${plan.outletsUsed} outlets absorb the output at ${plan.weightedKm.toFixed(1)} km volume-weighted road distance${plan.shortfallPct > 0 ? `; ${Math.round(plan.shortfallPct)}% has no outlet within ${CASCADE_REACH_KM} km` : ''}. 15 km scores 100, 80 km scores 0.` : `${stations} operational CNG/mother stations within 50 km; 6 or more scores 100.` },
    { label: 'GAIL offtake quantity', weight: 25, value: quantity, ...(gaUnknown ? { known: false } : {}), basis: quantityKnown ? `${Math.round(share * 100)}% of planned output accepted${terms}${E.offtake ? ' (confirmed)' : ' (entered, unconfirmed)'}.` : `Firm Tripartite Agreement with GAIL as Synchro Operator and payer on every route (GOBARdhan handbook cl. 4.2, 7.1, 8.3.2). Offtake route: ${ROUTE_NAMES[G.mode] || G.mode}${fin(G.distanceKm) ? ` (${G.distanceKm.toFixed(1)} km)` : ''}${G.ga ? `; CGD-route firm quantity is capped by residual intake in the primary and adjacent GAs (handbook cl. 5.3.1): ${G.ga.gas.length ? G.ga.gas.map(g => `${g.code}${g.own ? ' own' : ''} ${g.tpd} TPD`).join(', ') : 'no GA capacity data'} for a ${G.ga.requestTpd} TPD request` : ''}, ${gaUnknown ? 'credit unresolved (0.5 midpoint)' : `credited ${Math.round(G.credit * 100)}%`}${terms}. Preference ${GAIL_OFFTAKE.routePreference.map(m => ROUTE_NAMES[m] || m).join(' > ')}; a route counts when within ${Object.entries(GAIL_OFFTAKE.reachKm).map(([m, k]) => `${k} km for ${ROUTE_NAMES[m] || m}`).join(', ')} and its base margin is positive${G.qualified ? '' : '. No route qualified, so the last preference is used'}.` },
    { label: 'Commissioning timing, GAIL route', weight: 10, value: timing, basis: mode === 'cascade' ? 'Cascade can start with plant commissioning, subject to buyer agreement.' : `${months}-month ${ROUTE_NAMES[mode]} lead time; 6 months scores 100, 30 months scores 0.` },
    { label: 'GAIL cluster potential', weight: 10, value: cluster, known: clusterKnown, basis: !clusterKnown ? 'No listed tap-off or plant data.' : tap > 25 ? 'Nearest tap-off beyond 25 km.' : `${TC.plants} registered plant(s), ${Math.round(TC.tpd)} TPD, within ${TC.radiusKm} km of the nearest tap-off; with this plant ${Math.round(combined)} TPD (cluster model prefers 2+ plants and 20 TPD or more). Proximity is not approved membership. The same plants also reduce feedstock supply in Feedstock & land (registered-plant competition), so they count both ways.` },
    { label: 'Pressure and quality requirements', weight: 10, value: pressure, basis: E.offtake ? 'Confirmed with buyer.' : mode === 'cascade' ? 'Cascade at 250 bar to the CBG quality specification; GAIL test protocol unconfirmed.' : 'GAIL injection pressure and CBG quality specification are standard; metering and test protocol at this point unconfirmed.' },
  ];
}

export function siteScore(I) {
  const parts = {}, gates = [], caps = [], E = I.evidence || {}, X = I.estimates;
  const weights = X ? SITE_WEIGHTS : LEGACY_WEIGHTS;
  let strategy = null;
  if (X) {
    const R = strategicRoute(I), best = R.best;
    strategy = { bestRoute: best?.mode || null, highestMarginRoute: R.highestMargin?.mode || null, highestMarginKg: R.highestMargin?.marginKg ?? null, basis: R.basis, selectedRoute: I.deliveryMode || null, priceKg: I.priceKg, routes: R.routes };
    const ef = economicsFactors(I, R), ec = composite(ef, 0.08);
    parts.economics = { v: ec.v, low: ec.low, high: ec.high, ulow: ec.ulow, uhigh: ec.uhigh, unresolvedWeight: ec.unresolvedWeight, status: best ? (I.economics?.complete ? 'confirmed' : 'modelled') : 'unknown', factors: ef,
      short: best ? `${ROUTE_NAMES[best.mode] || best.mode}: margin ${rs(best.marginKg)}/kg, delivery ${fin(best.deliveryKg) ? rs(best.deliveryKg) : '–'}/kg` : 'Route economics unavailable',
      note: `Full delivered cost on the best route (${R.basis}${best && I.deliveryMode && best.mode !== I.deliveryMode ? `; your plan uses ${ROUTE_NAMES[I.deliveryMode] || I.deliveryMode}` : ''}). Base margin 35%, downside 15%, delivery 20%, feedstock 15%, electricity 7%, plant capital 8%. Each element is scored against a fixed ₹/kg benchmark, so a ₹3/kg route saving moves the score even when gas price is high.` };
    const factors = offtakeFactors(I, R), c = composite(factors);
    const zero = I.offtakeCoverage === 0 && E.offtake;
    parts.offtake = { gail: gailRoute(I, R), v: zero ? 0 : c.v, low: zero ? 0 : c.low, high: zero ? 0 : c.high, ulow: zero ? 0 : c.ulow, uhigh: zero ? 0 : c.uhigh, unresolvedWeight: zero ? 0 : c.unresolvedWeight, status: E.offtake ? 'confirmed' : 'modelled', factors,
      short: `${fin(I.analysis?.tapoff?.d) ? `Tap-off ${I.analysis.tapoff.d.toFixed(1)} km · ` : ''}${I.offtakeCoverage != null ? `${Math.round(clamp(I.offtakeCoverage) * 100)}% quantity accepted` : `GAIL via ${ROUTE_NAMES[gailRoute(I, R).mode] || gailRoute(I, R).mode}`}`, note: 'Pipeline injection access 30%, GAIL offtake quantity 25%, cascade market depth 15%, timing 10%, GAIL cluster potential 10%, pressure/quality 10%. Delivery cost is scored in Cost & margin. Confirmed zero acceptance scores zero. GA residual caps the GAIL credit on CGD and cascade routes only.' };
    const P = X.procurement?.selected, F = X.feedstock;
    if (P && F) {
      const share = F.unresolvedShare || 0;
      parts.feedstock = { v: F.value, low: F.low, high: F.high, ulow: F.value - share * 0.5, uhigh: F.value + share * 0.5, unresolvedWeight: Math.round(share * 100), status: E.feedstock ? 'confirmed' : share >= 0.5 || !P.observed ? 'unknown' : 'modelled',
        short: `₹${Math.round(P.deliveredPerT)}/t delivered; ${P.coverage.toFixed(1)}× screened Napier supply`,
        factors: [...Object.entries(PROCUREMENT_WEIGHTS).map(([k, w]) => ({ label: `Napier ${k}`, weight: Math.round(w * F.napierFraction), value: P.criteria[k], basis: `Procurement criterion; weight ${w}% of the Napier share` })), ...(F.others || []).map(o => ({ label: o.name, weight: Math.round(o.share * 100), value: o.quantified ? clamp(o.coverage) : 0.5, known: o.quantified, basis: o.quantified ? `${o.coverage.toFixed(2)}× entered supply / requirement` : 'No quantified surplus: unresolved' }))],
        note: `Napier: land 25%, irrigation 25%, delivered-cost affordability 20%, haul 15%, seasonality 10%, evidence 5%, multiplied by supply and water bottlenecks and capped by evidence (${Math.round(P.landEvidenceCap * 100)}). Other feedstocks are weighted by gas share; unquantified supply is unresolved, not zero. Gross agricultural acreage alone cannot score highly.` };
    }
    const W = X.water;
    parts.water = { v: W.value, low: W.low, high: W.high, ulow: W.ulow ?? W.value, uhigh: W.uhigh ?? W.value, unresolvedWeight: W.unresolvedWeight || 0, status: W.status, factors: W.factors, short: W.status === 'confirmed' ? 'Tested supply / demand' : `Regional groundwater; ${X.groundwater.n} wells`, note: `Extraction category 40%, dry-season depth 25%, trend 15%, demand vs assessed unused resource 20%. ${W.quality} Monitoring levels do not establish bore depth, discharge or drilling success.` };
    parts.power = { v: X.power.value, low: X.power.low, high: X.power.high, ulow: X.power.status === 'unknown' ? X.power.low : X.power.value, uhigh: X.power.status === 'unknown' ? X.power.high : X.power.value, unresolvedWeight: X.power.status === 'unknown' ? 100 : 0, status: X.power.status || 'modelled', factors: X.power.factors, short: X.power.lead ? `${X.power.lead.name}, ${X.power.lead.voltageKv} kV, ${X.power.lead.d.toFixed(1)} km` : 'Power access unresolved', note: X.power.note };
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
  if (I.villageKm != null) gates.push({ ok: I.villageKm >= (I.setbackKm ?? 1.5), text: `Mapped habitation ${I.villageKm.toFixed(2)} km; setback ${I.setbackKm ?? 1.5} km. Verify boundaries.` });
  else gates.push({ ok: null, text: 'Habitation / setback verification pending.' });
  if (I.mixValid === false) gates.push({ ok: false, text: 'Feedstock gas shares must total 100% before comparing feasibility or profit.' });
  if (E.feedstock && !(I.feedCoverage >= 1)) gates.push({ ok: false, text: 'Entered feedstock supply does not cover the planned recipe after reserve.' });
  if (E.offtake && !(I.offtakeCoverage >= 1)) gates.push({ ok: false, text: I.offtakeCoverage === 0 ? 'Confirmed buyer acceptance is zero.' : 'Entered buyer acceptance does not cover full planned output.' });
  if ((!X || E.water) && I.waterSupplyM3Day >= 0 && I.waterSupplyM3Day < I.waterM3Day && (I.waterSupplyM3Day > 0 || E.water)) gates.push({ ok: false, text: 'Entered plant water supply is below demand.' });
  gates.push(floodGate(I.flood, E.flood));
  if (E.protected === 'fail' || E.title === 'fail') gates.push({ ok: false, text: 'An entered land-title or protected-area check fails.' });
  const have = Object.keys(parts).length, of = Object.keys(weights).length;
  const weighted = side => Object.entries(parts).reduce((s, [k, p]) => s + weights[k] * (side ? (p[side] ?? clamp(p.v + (side === 'low' ? -0.12 : 0.12))) : p.v), 0);
  const raw = have ? Math.round(weighted()) : null;
  const score = have === of ? raw : null;
  const range = have === of ? [Math.min(raw, Math.round(weighted('low'))), Math.max(raw, Math.round(weighted('high')))] : null;
  // Range from unresolved inputs alone: known parts at their value, unresolved parts at their bounds.
  const unresolvedRange = have === of ? [0, 1].map(end => Math.round(Object.entries(parts).reduce((s, [k, p]) => s + weights[k] * ((end ? p.uhigh : p.ulow) ?? p.v), 0))) : null;
  const unresolved = Object.keys(parts).filter(k => parts[k].status === 'unknown' || (parts[k].unresolvedWeight || 0) >= 30);
  const unresolvedPoints = Object.entries(parts).reduce((s, [k, p]) => s + weights[k] * (p.unresolvedWeight || 0) / 100, 0);
  return { score, range, unresolvedRange, unresolvedPoints: Math.round(unresolvedPoints), tierChangePossible: unresolvedRange ? tierOf(unresolvedRange[0]) !== tierOf(unresolvedRange[1]) : null, provisional: raw, raw, parts, gates, caps, have, of, weights, strategy, ai: !!X?.coverage.ai, modelVersion: SCORE_MODEL_VERSION, unresolved };
}

// Flood gate: screening data can fail or flag a site for review but never passes it without both metrics.
// A field check ('pass' / 'fail') overrides the screen; both are shown.
export function floodGate(F, field, G = FLOOD_GATE) {
  const occ = F?.occurrencePct, max = F?.maxOccurrence500m, hand = F?.hand, why = [];
  if (fin(occ) && occ > G.occurrenceFailPct) why.push(`water seen at the pin in ${occ}% of observations`);
  if (fin(hand) && hand < G.handFailM) why.push(`below the ${G.handFailM} m fail level`);
  let status = why.length ? 'fail' : null;
  if (!status && fin(hand) && hand < G.handReviewM) why.push(`below the ${G.handReviewM} m review level`);
  if (!status && fin(max) && max > G.occurrenceFailPct) why.push(`water within ${G.bufferM} m in up to ${max}% of observations`);
  if (!status) status = why.length ? 'review' : fin(occ) && fin(hand) ? 'pass' : 'pending';
  const screen = status === 'pending' ? (F?.error ? `screen unavailable: ${F.error}` : 'flood screen pending') : `screen ${status}: JRC occurrence ${occ ?? '—'}% at pin, max ${max ?? '—'}% within ${G.bufferM} m; height above drainage ${hand ?? '—'} m${why.length ? ` (${why.join('; ')})` : ''}`;
  if (field === 'pass' || field === 'fail') return { ok: field === 'pass', kind: 'flood', status: field, screen: status, text: `Flood and drainage: field check ${field} (${screen}).` };
  return { ok: status === 'pass' ? true : status === 'fail' ? false : null, kind: 'flood', status, screen: status, text: status === 'pending' ? `Flood check pending (${screen}).` : `Flood and drainage ${screen}. Confirm on site.` };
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

// C. Constraints that a high proximity score cannot override.
export function constraints(S, I) {
  const out = [], C = I.economics, P = I.estimates?.procurement?.selected, inv = I.estimates?.inputs?.inventorySummary;
  for (const g of S.gates.filter(g => g.ok === false)) out.push({ severity: 'critical', kind: 'gate', text: g.text });
  for (const g of S.gates.filter(g => g.status === 'review')) out.push({ severity: 'material', kind: 'flood', text: g.text });
  if (C?.marginKg != null && C.marginKg < 0) out.push({ severity: 'critical', kind: 'economics', text: `Base margin is −₹${Math.abs(C.marginKg).toFixed(2)}/kg after full delivered cost and annualised capital.` });
  else if (C?.downsideMargin != null && C.downsideMargin < 0) out.push({ severity: 'material', kind: 'economics', text: `Downside margin is −₹${Math.abs(C.downsideMargin).toFixed(2)}/kg (${DOWNSIDE_TEXT}).` });
  const G = C?.digestate;
  if (G?.coverage != null && G.coverage < 1) out.push({ severity: 'material', kind: 'digestate', text: `Estimated FOM demand within ${G.radiusKm} km takes ${Math.round(G.coverage * 100)}% of ${Math.round(G.digestateT).toLocaleString('en-IN')} t/yr digestate; ${Math.round(G.disposalT).toLocaleString('en-IN')} t/yr disposal costed at ₹${DISPOSAL_INR_T}/t (₹${(C.costs?.digestateDisposal ?? 0).toFixed(2)}/kg).` });
  if (P && P.requiredT > 0 && P.shortfallT / P.requiredT > 0.1) out.push({ severity: 'material', kind: 'supply', text: `Screened Napier supply inside ${P.radius} km covers ${Math.round(100 * P.sourcedT / P.requiredT)}% of demand; the gap is costed as outside supply but not identified.` });
  if (inv?.annualShortfallT > 0 && I.evidence?.feedstock) out.push({ severity: 'critical', kind: 'supply', text: `Confirmed annual feedstock shortfall of ${Math.round(inv.annualShortfallT).toLocaleString('en-IN')} t.` });
  return out;
}

// D. Information flags: context only. Never used in the score, gates, constraints or verdict.
export function infoFlags(I) {
  const flags = [], ga = I.analysis?.ga, r = ga?.residual_tpd ?? ga?.residual, out = (I.tpd || 0) * (I.utilisationPct ?? 100) / 100;
  if (fin(r) && r < out) flags.push({ kind: 'info', text: `Mapped GA residual ${+r.toFixed(2)} TPD is below planned output ${+out.toFixed(2)} TPD. Check adjacent GA, trunk cluster or cascade outlets before relying on this GA.` });
  return flags;
}

export function decide(S, I, extra = {}) {
  const E = I.evidence || {}, gaps = [], market = I.economics;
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
  let title = 'Verification pending', tone = 'amber', summary = 'Complete essential checks before treating this site as feasible.', investigate = 'Investigate with caution';
  if (critical.length) { title = critical.some(c => c.kind === 'economics') ? 'Procurement and sales do not balance' : 'Constraint to resolve'; tone = 'red'; summary = critical.map(c => c.text).join(' '); investigate = 'Not on current evidence unless the constraint is resolved'; }
  else if (S.score == null) { title = 'Assessment incomplete'; tone = 'grey'; summary = 'Results arrive independently. Missing data stays unknown.'; investigate = 'Wait for source checks'; }
  else if (material.length) { title = material.some(c => c.kind === 'supply') ? 'Feedstock gap to resolve' : 'Margin sensitive to downside'; tone = 'amber'; summary = material.map(c => c.text).join(' '); investigate = 'Investigate only if the gap can be closed'; }
  else if (!gaps.length) { title = S.score >= 70 ? 'Candidate for detailed DPR' : 'Compare alternatives'; tone = S.score >= 70 ? 'green' : 'amber'; summary = 'Entered checks confirmed; economics and engineering still need review.'; investigate = S.score >= 70 ? 'Yes: proceed to DPR' : 'Compare alternatives first'; }
  else if (I.estimates) { title = tierOf(S.score); tone = S.score >= 70 ? 'lime' : 'amber'; summary = 'Automatic planning estimate. Commercial and field verification remain separate.' + (S.tierChangePossible ? ` Unresolved inputs could move the score between ${S.unresolvedRange.join(' and ')}.` : ''); investigate = S.score >= 70 ? 'Yes: worth field investigation' : S.score >= 45 ? 'Possibly: investigate after cheaper alternatives' : 'Unlikely on current evidence'; }
  const verify = [
    ...(I.estimates ? [{ k: 'economics', bad: !market?.complete, text: `Get EPC, feedstock and ${ROUTE_NAMES[S.strategy?.bestRoute] || 'delivery'} quotations; Cost & margin uses planning values until quotes are entered.` }] : []),
    { k: 'offtake', bad: !E.offtake, text: 'Confirm full quantity, delivery point, pressure, quality and commercial terms in writing. GA residual is contextual only.' },
    { k: 'feedstock', bad: !E.feedstock, text: `Confirm monthly supply, irrigation and contracts; Napier needs about ${Math.round(extra.acres || 0).toLocaleString('en-IN')} acres before supply reserve.` },
    { k: 'water', bad: !E.water, text: `Test seasonal yield, quality and recovery at this pin against ${Math.round(I.waterM3Day || 0)} m³/day. Monitoring levels are not bore depth.` },
    { k: 'power', bad: !I.powerConfirmed, text: `Ask the DISCOM for a feasibility letter: ${Math.round(extra.kva || 0)} kVA, supply voltage, feeder headroom, route, charges and lead time.` },
    { k: 'site', bad: !E.setback, text: 'Verify plot boundaries, habitation setback, access, flood/drainage, title and protected land.' },
  ];
  const confidence = evidence ? (critical.length ? 'Low' : evidence.label) : (!gaps.length ? 'High' : gaps.length <= 3 && S.have === 4 ? 'Medium' : 'Low');
  return { tone, title, summary, investigate, cap: null, confidence, evidence, constraints: blockers, gaps, flags: infoFlags(I),
    strengths: Object.keys(S.parts).filter(k => S.parts[k].v >= 0.7 && S.parts[k].status !== 'unknown'), weak: Object.keys(S.parts).filter(k => S.parts[k].v < 0.5 && S.parts[k].status !== 'unknown'), verify };
}
