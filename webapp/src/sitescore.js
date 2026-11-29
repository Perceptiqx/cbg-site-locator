// Attractiveness and verification readiness are separate. GA residual is display-only.
export const SITE_WEIGHTS = { offtake: 35, feedstock: 35, water: 20, power: 10 };
export const RESIDUE_FULL = 0.5;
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
export function siteScore(I) {
  const parts = {}, gates = [], caps = [], E = I.evidence || {};
  if(I.analysis?.score!=null||I.offtakeCoverage!=null){
   const network=I.analysis?.score==null?.5:Math.max(0,Math.min(1,I.analysis.score/100)),delivery=I.deliveryCostKg!=null&&I.priceKg>0?lin(I.deliveryCostKg/I.priceKg,0,.25):.5;
   const quantityKnown=I.offtakeCoverage!=null,quantity=quantityKnown?Math.max(0,Math.min(1,I.offtakeCoverage)):.5;
   let v=I.estimates?.4*network+.3*delivery+.3*quantity:(quantityKnown?quantity:network);if(!I.estimates&&I.deliveryCostKg!=null&&I.priceKg>0)v=.6*v+.4*delivery;if(quantityKnown&&quantity===0&&E.offtake)v=0;
   parts.offtake={v,low:quantityKnown&&quantity===0&&E.offtake?0:Math.max(0,v-(quantityKnown?.08:.15)),high:quantityKnown&&quantity===0&&E.offtake?0:Math.min(1,v+(quantityKnown?.08:.15)),status:E.offtake?'confirmed':'modelled',short:quantityKnown?Math.round(quantity*100)+'% quantity matched; verify delivery':'Network and cost screen; buyer quantity unconfirmed',note:'Network access 40%, delivery affordability 30%, quantity match 30%. Unconfirmed quantity uses a neutral scenario with a broad planning range. Confirmed zero acceptance scores zero. GA residual contributes zero.',factors:[{label:'Network access',weight:40,value:network,basis:'Mapped network screening; not an acceptance agreement.'},{label:'Delivery affordability',weight:30,value:delivery,basis:'Delivery cost relative to net gas price; 0–25% band.'},{label:'Buyer quantity match',weight:30,value:quantity,basis:quantityKnown?'Entered accepted quantity / planned output; confirmation remains separate.':'Unresolved quantity uses 50% as a scenario midpoint; not a demand estimate.'}]};
  }
  if (I.needAcres === 0 && I.feedCoverage != null) parts.feedstock = { v: Math.min(1, I.feedCoverage), short: 'Selected feedstock supply coverage', note: 'Supply must be confirmed by source and month.' };
  else if (I.napierAble25 != null && I.needAcres > 0) {
    const ratio = I.napierAble25 / I.needAcres, potential = Math.min(1, ratio / 1.5);
    parts.feedstock = { v: I.feedCoverage == null ? potential : Math.min(potential, I.feedCoverage), short: `${ratio.toFixed(1)}× estimated land coverage`, note: 'Potential land is not irrigated or contracted supply. Gross mill capacity is excluded.' };
  }
  if ((I.waterSupplyM3Day > 0 || (I.evidence?.water&&I.waterSupplyM3Day===0)) && I.waterM3Day > 0) parts.water = { v: Math.min(1, I.waterSupplyM3Day / I.waterM3Day), short: `${Math.round(I.waterSupplyM3Day)} / ${Math.round(I.waterM3Day)} m³/day`, note: 'Water balance at the pin; confidence depends on a local yield test.' };
  // Regional monitoring levels are displayed, never substituted for water supply at the pin.
  const options = (I.powerOptions || []).filter(x => x.suitable && Number.isFinite(x.d));
  if (I.powerConfirmed) parts.power = { v: 1, short: 'Connection feasibility confirmed', note: 'User confirmed utility feasibility; retain sanction and quotation.' };
  else if (options.length) {
    const b = options.sort((a, b) => a.d - b.d)[0];
    parts.power = { v: 0.7 * lin(b.d, 0.2, 12), short: `${b.voltageKv} kV candidate ${b.d.toFixed(1)} km`, note: 'Capacity, ownership, route and DISCOM sanction unconfirmed.' };
  }
  if (I.estimates) {
    const E=I.estimates;
    if(!I.evidence?.water)parts.water={v:E.water.value,low:E.water.low,high:E.water.high,status:I.evidence?.water?'confirmed':E.groundwater.n?'modelled':'unknown',short:`Regional water suitability; ${E.groundwater.n} wells`,note:`65% extraction-category suitability + 35% summer-depth suitability. ${E.groundwater.method}. Bore count does not establish supply.`};
    parts.power={v:E.power.value,low:E.power.low,high:E.power.high,status:E.power.status||'modelled',factors:E.power.factors,short:E.power.lead?`${E.power.lead.name} ${E.power.lead.d.toFixed(1)} km`:'Power access unresolved',note:E.power.note};
    if(E.procurement&&E.feedstock){const P=E.procurement.selected;parts.feedstock={v:E.feedstock.value,low:E.feedstock.low,high:E.feedstock.high,status:I.evidence?.feedstock?'confirmed':P.observed?'modelled':'unknown',short:`₹${Math.round(P.deliveredPerT)}/t; ${P.coverage.toFixed(1)}× screened supply`,note:'Land 25%, farm irrigation 25%, delivered-cost affordability 20%, haul logistics 15%, seasonality 10%, evidence 5%; water/supply bottlenecks and evidence ceilings apply. Crop area alone never earns 100. Non-Napier gas shares are weighted by their own supply coverage; Napier surplus cannot cancel another feedstock shortage.'};}
    else if(parts.feedstock){const ratio=I.needAcres>0?E.landLow/I.needAcres:0;parts.feedstock.low=Math.min(parts.feedstock.v,Math.min(1,ratio/1.5));parts.feedstock.high=Math.max(parts.feedstock.v,Math.min(1,E.landHigh/Math.max(1,I.needAcres)/1.5));}
  }
  if (I.villageKm != null) gates.push({ ok: I.villageKm >= (I.setbackKm ?? 1.5), text: `Mapped habitation ${I.villageKm.toFixed(2)} km; setback ${I.setbackKm ?? 1.5} km. Verify boundaries.` });
  else gates.push({ ok: null, text: 'Habitation / setback verification pending.' });
  if(I.mixValid===false)gates.push({ok:false,text:'Feedstock gas shares must total 100% before comparing feasibility or profit.'});
  if(I.evidence?.feedstock&&!(I.feedCoverage>=1))gates.push({ok:false,text:'Entered feedstock supply does not cover the planned recipe after reserve.'});
  if(I.evidence?.offtake && !(I.offtakeCoverage>=1))gates.push({ok:false,text:'Entered buyer acceptance does not cover full planned output.'});
  if ((!I.estimates||I.evidence?.water) && I.waterSupplyM3Day >= 0 && I.waterSupplyM3Day < I.waterM3Day && (I.waterSupplyM3Day>0||I.evidence?.water)) gates.push({ ok: false, text: 'Entered plant water supply is below demand.' });
  if (E.flood === 'fail' || E.protected === 'fail' || E.title === 'fail') gates.push({ ok: false, text: 'An entered land, flood or protected-area check fails.' });
  const have = Object.keys(parts).length;
  const raw = have ? Math.round(Object.entries(parts).reduce((s, [k, p]) => s + SITE_WEIGHTS[k] * p.v, 0)) : null;
  const bounds=side=>Math.round(Object.entries(parts).reduce((s,[k,p])=>s+SITE_WEIGHTS[k]*(p[side]??Math.max(0,Math.min(1,p.v+(side==='low'?-.12:.12)))),0));
  return { score: have === 4 ? raw : null, range:have===4?[Math.min(raw,bounds('low')),Math.max(raw,bounds('high'))]:null, provisional: raw, raw, parts, gates, caps, have, of: 4, ai: !!I.estimates?.coverage.ai,modelVersion:'screening-6.0',unresolved:Object.keys(parts).filter(k=>parts[k].status==='unknown') };
}
export function decide(S, I, extra = {}) {
  const E = I.evidence || {}, gaps = [];
  if (S.have < S.of) gaps.push(`${S.of - S.have} parts unavailable`);
  if (!E.offtake) gaps.push('full-volume buyer / delivery acceptance unconfirmed');
  if (!E.feedstock) gaps.push('monthly feedstock and farm irrigation unconfirmed');
  if (!E.water) gaps.push('sustainable water supply at this pin unconfirmed');
  if (!I.powerConfirmed) gaps.push('DISCOM capacity and route unconfirmed');
  if (!E.setback) gaps.push('habitation boundary unverified');
  for (const [k, label] of [['title', 'land title'], ['flood', 'flood and drainage'], ['protected', 'forest / protected land']]) if (E[k] !== 'pass') gaps.push(`${label} check pending`);
  if(I.gw?.age_days>120)gaps.push('regional groundwater reading over 120 days old');
  const market=I.economics;
  if(market?.downsideMargin<0)gaps.push('downside procurement/sales margin is negative');
  if(I.estimates?.procurement?.selected.shortfallT>1)gaps.push('screened feedstock shortfall inside selected radius');
  const failed = S.gates.filter(g => g.ok === false);
  let title = 'Verification pending', tone = 'amber', summary = 'Complete essential checks before treating this site as feasible.';
  if (failed.length) { title = 'Constraint to resolve'; tone = 'red'; summary = failed.map(g => g.text).join(' '); }
  else if (S.score == null) { title = 'Assessment incomplete'; tone = 'grey'; summary = 'Results arrive independently. Missing data stays unknown.'; }
  else if (!gaps.length) { title = S.score >= 70 ? 'Candidate for detailed DPR' : 'Compare alternatives'; tone = S.score >= 70 ? 'green' : 'amber'; summary = 'Entered checks confirmed; economics and engineering still need review.'; }
  else if (I.estimates && market?.marginKg<0) {title='Procurement and sales do not balance';tone='red';summary='Estimated net realisation is below full delivered cost. Compare catchments, plant size, feedstock mix and delivery route.';}
  else if (I.estimates && market?.downsideMargin<0) {title='Margin sensitive to downside';tone='amber';summary='Base assumptions cover costs, but the price/feedstock/power stress case loses money. Review the procurement and sales balance.';}
  else if (I.estimates) {title=S.score>=70?'Promising screening candidate':S.score>=45?'Compare and investigate':'Weak screening candidate';tone=S.score>=70?'lime':'amber';summary='Automatic planning estimate; live evidence updates the score. Commercial and field verification remain separate.';}
  const verify = [
    { k: 'offtake', bad: !E.offtake, text: 'Confirm full quantity, delivery point, pressure, quality and commercial terms in writing. GA residual is contextual only.' },
    { k: 'feedstock', bad: !E.feedstock, text: `Confirm monthly supply, irrigation and contracts; Napier needs about ${Math.round(extra.acres || 0).toLocaleString('en-IN')} acres before supply reserve.` },
    { k: 'water', bad: !E.water, text: `Test seasonal yield, quality and recovery at this pin against ${Math.round(I.waterM3Day || 0)} m³/day. Monitoring levels are not bore depth.` },
    { k: 'power', bad: !I.powerConfirmed, text: `Confirm 11/33 kV feeder capacity, sanctioned demand (estimate ${Math.round(extra.kva || 0)} kVA), route, cost and lead time with the DISCOM.` },
    { k: 'site', bad: !E.setback, text: 'Verify plot boundaries, habitation setback, access, flood/drainage, title and protected land.' },
  ];
  return { tone, title, summary, cap: null, confidence: !gaps.length ? 'High' : gaps.length <= 3 && S.have === 4 ? 'Medium' : 'Low', gaps,
    strengths: Object.keys(S.parts).filter(k => S.parts[k].v >= 0.75), weak: Object.keys(S.parts).filter(k => S.parts[k].v < 0.5), verify };
}
