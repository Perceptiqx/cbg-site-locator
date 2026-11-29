// screening-7.0. Three separate outputs:
//   A. site attractiveness score (weighted parts),
//   B. evidence completeness and confidence,
//   C. critical constraints and commercial viability.
// GA residual is display-only and never enters any of them.
import { PROCUREMENT_WEIGHTS } from './procurement.js';
export const SITE_WEIGHTS = { offtake: 35, feedstock: 35, water: 20, power: 10 };
export const SCORE_MODEL_VERSION = 'screening-7.1';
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

export function offtakeFactors(I) {
  const E = I.evidence || {}, A = I.analysis || {}, mode = I.deliveryMode || 'cascade';
  const quantityKnown = I.offtakeCoverage != null, quantity = quantityKnown ? clamp(I.offtakeCoverage) : 0.5;
  const deliveryKnown = I.deliveryCostKg != null && I.priceKg > 0, delivery = deliveryKnown ? lin(I.deliveryCostKg / I.priceKg, 0, 0.25) : 0.5;
  const pipeline = mode !== 'cascade', stations = (A.cng50 ?? 0) + (Number.isFinite(A.mother?.d) && A.mother.d <= 50 ? 1 : 0);
  const pipelineLead = mode === 'cgd' || I.pipelineTarget === 'cgd' ? Number.isFinite(A.cgs?.d) && A.cgs.d <= 50 : Number.isFinite(A.tapoff?.d) && A.tapoff.d <= 25;
  const market = E.offtake && quantity >= 1 ? 1 : pipeline ? (pipelineLead ? 0.6 : 0) : clamp(stations / 6);
  const months = I.pipelineLeadMonths || 12, interim = mode === 'interim' ? clamp((I.interimDays || 0) / Math.max(1, I.days || 330)) : 0;
  const timing = mode === 'cascade' ? 0.9 : clamp(1 - (months - 6) / 24) * (1 - interim) + 0.9 * interim;
  const pressure = E.offtake ? 1 : pipeline ? 0.5 : 0.8;
  return [
    { label: 'Delivery affordability', weight: 35, value: delivery, known: deliveryKnown, basis: deliveryKnown ? `Delivery ₹${I.deliveryCostKg.toFixed(2)}/kg is ${(100 * I.deliveryCostKg / I.priceKg).toFixed(1)}% of net gas price; 0% scores 100, 25% scores 0. Route distance enters here only.` : 'Delivery cost not calculable.' },
    { label: 'Accepted buyer quantity', weight: 30, value: quantity, known: quantityKnown, basis: quantityKnown ? `${Math.round(quantity * 100)}% of planned output accepted${E.offtake ? ' (confirmed)' : ' (entered, unconfirmed)'}.` : 'No buyer acceptance recorded: unresolved 0.5 midpoint, 0–1 band. Not a demand estimate.' },
    { label: pipeline ? 'Offtaker access (single operator)' : 'Buyer options within 50 km', weight: 15, value: market, basis: pipeline ? (pipelineLead ? 'Listed injection lead exists; one operator means concentration risk until a contract is signed.' : 'No listed injection lead in range.') : `${stations} operational CNG/mother stations within 50 km; 6 or more scores 100. Station count is not demand.` },
    { label: 'Commissioning timing', weight: 10, value: timing, basis: mode === 'cascade' ? 'Cascade can start with plant commissioning, subject to buyer agreement.' : `${months}-month pipeline lead time; 6 months scores 100, 30 months scores 0.` },
    { label: 'Pressure and quality requirements', weight: 10, value: pressure, basis: E.offtake ? 'Confirmed with buyer.' : pipeline ? 'Operator injection pressure, gas-quality and metering specification unconfirmed.' : 'Cascade at 250 bar to the CBG quality specification; buyer test protocol unconfirmed.' },
  ];
}

export function siteScore(I) {
  const parts = {}, gates = [], caps = [], E = I.evidence || {}, X = I.estimates;
  if (X) {
    const factors = offtakeFactors(I), c = composite(factors);
    const zero = I.offtakeCoverage === 0 && E.offtake;
    parts.offtake = { v: zero ? 0 : c.v, low: zero ? 0 : c.low, high: zero ? 0 : c.high, ulow: zero ? 0 : c.ulow, uhigh: zero ? 0 : c.uhigh, unresolvedWeight: zero ? 0 : c.unresolvedWeight, status: E.offtake ? 'confirmed' : 'modelled', factors,
      short: I.offtakeCoverage != null ? `${Math.round(clamp(I.offtakeCoverage) * 100)}% quantity accepted` : 'Buyer quantity unresolved', note: 'Delivery affordability 35%, accepted quantity 30%, buyer options/concentration 15%, timing 10%, pressure/quality 10%. Network proximity is context only (it already drives delivery cost). Confirmed zero acceptance scores zero. GA residual contributes zero.' };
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
  if (E.flood === 'fail' || E.protected === 'fail' || E.title === 'fail') gates.push({ ok: false, text: 'An entered land, flood or protected-area check fails.' });
  const have = Object.keys(parts).length;
  const weighted = side => Object.entries(parts).reduce((s, [k, p]) => s + SITE_WEIGHTS[k] * (side ? (p[side] ?? clamp(p.v + (side === 'low' ? -0.12 : 0.12))) : p.v), 0);
  const raw = have ? Math.round(weighted()) : null;
  const score = have === 4 ? raw : null;
  const range = have === 4 ? [Math.min(raw, Math.round(weighted('low'))), Math.max(raw, Math.round(weighted('high')))] : null;
  // Range from unresolved inputs alone: known parts at their value, unresolved parts at their bounds.
  const unresolvedRange = have === 4 ? [0, 1].map(end => Math.round(Object.entries(parts).reduce((s, [k, p]) => s + SITE_WEIGHTS[k] * ((end ? p.uhigh : p.ulow) ?? p.v), 0))) : null;
  const unresolved = Object.keys(parts).filter(k => parts[k].status === 'unknown' || (parts[k].unresolvedWeight || 0) >= 30);
  const unresolvedPoints = Object.entries(parts).reduce((s, [k, p]) => s + SITE_WEIGHTS[k] * (p.unresolvedWeight || 0) / 100, 0);
  return { score, range, unresolvedRange, unresolvedPoints: Math.round(unresolvedPoints), tierChangePossible: unresolvedRange ? tierOf(unresolvedRange[0]) !== tierOf(unresolvedRange[1]) : null, provisional: raw, raw, parts, gates, caps, have, of: 4, ai: !!X?.coverage.ai, modelVersion: SCORE_MODEL_VERSION, unresolved };
}

// B. Evidence completeness: weighted share of each part supported by observation or confirmation.
export function evidenceIndex(S, I) {
  const E = I.evidence || {}, X = I.estimates || {}, P = X.procurement?.selected;
  const level = {
    offtake: E.offtake ? 1 : I.offtakeCoverage != null ? 0.6 : 0.25,
    feedstock: E.feedstock ? 1 : Math.max(0.05, (P?.observed ? (X.groundwater?.n ? 0.45 : 0.35) : 0.1) - 0.3 * (X.feedstock?.unresolvedShare || 0)),
    water: E.water ? 1 : X.groundwater?.n >= 3 && X.groundwater?.category !== 'unknown' ? 0.45 : X.groundwater?.n ? 0.3 : 0.1,
    power: I.powerConfirmed ? 1 : X.power?.option ? clamp(X.power.option.evidence.value - 0.3) : 0.1,
  };
  const value = Object.entries(SITE_WEIGHTS).reduce((s, [k, w]) => s + w * level[k], 0);
  return { value: Math.round(value), level, label: value >= 70 ? 'High' : value >= 40 ? 'Medium' : 'Low', basis: 'Confirmed evidence 100%; entered/observed data 25–60%; planning priors 5–25%. Weighted with the score weights.' };
}

// C. Constraints that a high proximity score cannot override.
export function constraints(S, I) {
  const out = [], C = I.economics, P = I.estimates?.procurement?.selected, inv = I.estimates?.inputs?.inventorySummary;
  for (const g of S.gates.filter(g => g.ok === false)) out.push({ severity: 'critical', kind: 'gate', text: g.text });
  if (C?.marginKg != null && C.marginKg < 0) out.push({ severity: 'critical', kind: 'economics', text: `Base margin is −₹${Math.abs(C.marginKg).toFixed(2)}/kg after full delivered cost and annualised capital.` });
  else if (C?.downsideMargin != null && C.downsideMargin < 0) out.push({ severity: 'material', kind: 'economics', text: `Downside margin is −₹${Math.abs(C.downsideMargin).toFixed(2)}/kg (price −10%, feed and power +20%).` });
  if (P && P.requiredT > 0 && P.shortfallT / P.requiredT > 0.1) out.push({ severity: 'material', kind: 'supply', text: `Screened Napier supply inside ${P.radius} km covers ${Math.round(100 * P.sourcedT / P.requiredT)}% of demand; the gap is costed as outside supply but not identified.` });
  if (inv?.annualShortfallT > 0 && I.evidence?.feedstock) out.push({ severity: 'critical', kind: 'supply', text: `Confirmed annual feedstock shortfall of ${Math.round(inv.annualShortfallT).toLocaleString('en-IN')} t.` });
  return out;
}

export function decide(S, I, extra = {}) {
  const E = I.evidence || {}, gaps = [], market = I.economics;
  if (S.have < S.of) gaps.push(`${S.of - S.have} parts unavailable`);
  if (!E.offtake) gaps.push('full-volume buyer / delivery acceptance unconfirmed');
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
    { k: 'offtake', bad: !E.offtake, text: 'Confirm full quantity, delivery point, pressure, quality and commercial terms in writing. GA residual is contextual only.' },
    { k: 'feedstock', bad: !E.feedstock, text: `Confirm monthly supply, irrigation and contracts; Napier needs about ${Math.round(extra.acres || 0).toLocaleString('en-IN')} acres before supply reserve.` },
    { k: 'water', bad: !E.water, text: `Test seasonal yield, quality and recovery at this pin against ${Math.round(I.waterM3Day || 0)} m³/day. Monitoring levels are not bore depth.` },
    { k: 'power', bad: !I.powerConfirmed, text: `Ask the DISCOM for a feasibility letter: ${Math.round(extra.kva || 0)} kVA, supply voltage, feeder headroom, route, charges and lead time.` },
    { k: 'site', bad: !E.setback, text: 'Verify plot boundaries, habitation setback, access, flood/drainage, title and protected land.' },
  ];
  const confidence = evidence ? (critical.length ? 'Low' : evidence.label) : (!gaps.length ? 'High' : gaps.length <= 3 && S.have === 4 ? 'Medium' : 'Low');
  return { tone, title, summary, investigate, cap: null, confidence, evidence, constraints: blockers, gaps,
    strengths: Object.keys(S.parts).filter(k => S.parts[k].v >= 0.7 && S.parts[k].status !== 'unknown'), weak: Object.keys(S.parts).filter(k => S.parts[k].v < 0.5 && S.parts[k].status !== 'unknown'), verify };
}
