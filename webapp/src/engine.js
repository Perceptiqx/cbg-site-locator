import {FARM_DEFAULTS} from './farm-defaults.js';
import LIBRARY from '../public/data/feedstock_library.json' with { type: 'json' };
import {transportPay} from './delivery-model.js';
import {priceStack} from './price-stack.js';
import {PRICE_SCHEMES,DEFAULT_PRICE_SCHEME,INCLUDE_DELIVERY_PAY,CENTRAL_AID,STATE_INCENTIVE,MACHINERY_SHARE, DIGESTATE_MASS, FOM_MARKET, DISPOSAL_INR_T, DOWNSIDE, TRANSPORT_PAY_ROUTES, PROJECT_COST, OPERATING_BASE, NAPIER_BOOK, MARGA_15TPD, FLOOD_MITIGATION, HABITATION_SETBACK } from './config/model-config.js';
export { FLOOD_MITIGATION, HABITATION_SETBACK };
// sync_gail used as Model 8.1 downside price floor (ACP base, sync-sensitive downside). Model 8.4 turns the floor off.
import {deliveryCredit,cgdConnectivityAid} from './delivery-model.js';
import {GAIL_OFFTAKE} from './config/model-config.js';
import {MODEL_81_VERSION,activeModelVersion} from './config/scoring-mode.js';
import { cascadeLogisticsInrPerKg, fomNetInrPerKg } from './marga-finmodel.js';
export const FEEDSTOCKS = LIBRARY.feedstocks;
export const MODEL_VERSION = 2;
export const OFFTAKE_ARRANGEMENTS = ['none', 'reasonable_endeavours', 'firm'];
const SCHEME_FIELDS = {priceMmbtu: 'inrPerMmbtu', energyMmbtuKg: 'mmbtuPerKg'};
// Screening-7.2 default (ACP price on the synchronisation energy basis); detected so it can be re-derived from the scheme.
const LEGACY_PRICE = {priceMmbtu: PRICE_SCHEMES.acp_gobardhan.inrPerMmbtu, energyMmbtuKg: PRICE_SCHEMES.sync_gail.mmbtuPerKg};
export const DEFAULTS = {
  ...FARM_DEFAULTS,
  // Model 8.4: Napier ratio includes 5% silage (marga_15tpd); separate 12% storage loss removed (double-count).
  tpd: 15, napierShare: 100, napierRatio: NAPIER_BOOK.ratioTPerTCbg ?? 29.4, napierYield: MARGA_15TPD?.napier?.yieldTPerAcreYr ?? 150, days: 330, loss: 0, radius: 25,
  conv: {40: 5, 30: 30, 20: 20, 60: 10}, setbackKm: HABITATION_SETBACK.km ?? 1.5, priceScheme: DEFAULT_PRICE_SCHEME,
  priceMmbtu: PRICE_SCHEMES[DEFAULT_PRICE_SCHEME].inrPerMmbtu, energyMmbtuKg: PRICE_SCHEMES[DEFAULT_PRICE_SCHEME].mmbtuPerKg, plantState: '', offtakeArrangement: 'none', fomAgriAcres: 0, availableEquityCr: 0, machineryCapexCr: 0,
  ownPlantId:'', plantParcel:null, priceBasis: 'Unconfirmed scheme / contract', kwhPerKg: 0.9, tariff: 7, waterPerTpd: 10,
  mix: {napier: 100}, feedstockRates: {}, supply: {}, safetyFactor: 1.5,
  pipelineTarget:'trunk',deliveryMode: 'cascade', roadKm: 0, roadVerified: false, cascadePayloadKg: 0, cascadeCycleHours: 0,
  truckKmRate: 0, tripFixedCost: 0, cascadeAnnualCost: 0, compressionKwhKg: 0, deliveryCreditKg: 0,
  pipelineKm: 0, pipelineRateLakhKm: 0, injectionSkidLakh: 0, pipelineAnnualLakh: 0,
  interimDays: 0, pipelineLeadMonths: 0, connectionKm: 0, lineLakhKm: 0, powerFixedLakh: 0,
  demandChargeKvaMonth: MARGA_15TPD?.power?.demandChargeInrPerKvaMonth ?? 500, powerConfirmed: false, acceptedTpd: 0,
  waterSupplyM3Day: 0, boreDepthM: 0, pinWaterLevelM: 0, waterLevelKnown: false,
  boreYieldLpm: 0, pumpHours: 12, seasonalFactor: 0.7, waterStorageM3: 0, waterPriceM3: 0,
  waterCapexLakh: 0, irrigationEfficiency: 0.8, irrigationSource: 'unknown', canalMonths: [],
  plantCapexCr: 0, landCapexCr: 0, plantLandAcres: 0, landLakhPerAcre: 0, preopCr: 0, grantsCr: 0, subsidyDelayMonths: 12, workingCapitalCr: 0,
  labourLakhYr: 0, maintenanceLakhYr: 0, otherOpexLakhYr: 0, manureNetLakhYr: 0,
  interestPct: 10, years: 15, debtSharePct: 70, loanYears: 10, utilisationPct: OPERATING_BASE.steadyUtilisationPct ?? 88,
  evidence: {}, farmParcels: [], ownFarmSharePct: 0, farmCostAcreYr: 0,
  competingSupplyPct: 0, dairyDensityPerKm2: 0, storageCostTMonth: 0, loadFactor: 0.7, powerFactor: MARGA_15TPD?.power?.powerFactor ?? 0.95, biogasCh4Pct: 55,
  floodMitigation: false, floodMitigationCapexCr: 0,
};
const BOUNDS = {fomAgriAcres:[0,3000000],availableEquityCr:[0,1000],farmerMarginPct:[0,100],leaseRateAcreYr:[0,300000],farmTruckKmRate:[0,300],buyerPaymentDays:[0,365],farmerPaymentDays:[0,365],seasonalBufferDays:[0,365],salesDeductionPct:[0,30],creditLossPct:[0,20],farmStorageMonths:[0,12],farmPayloadT:[1,40],tpd:[1,100],napierShare:[0,100],napierRatio:[1,200],napierYield:[1,300],days:[1,365],loss:[0,90],radius:[5,50],setbackKm:[0,10],priceMmbtu:[0,10000],energyMmbtuKg:[0.001,0.1],kwhPerKg:[0.01,10],tariff:[0,100],waterPerTpd:[0.1,1000],irrigationEfficiency:[0.1,1],seasonalFactor:[0.01,1],pumpHours:[1,24],safetyFactor:[1,3],competingSupplyPct:[0,100],dairyDensityPerKm2:[0,5000],ownFarmSharePct:[0,100],utilisationPct:[1,100],interestPct:[0,50],years:[1,50],loanYears:[1,30],debtSharePct:[0,100],loadFactor:[0.3,1],powerFactor:[0.7,1],biogasCh4Pct:[40,75]};
export function normaliseInputs(raw = {}) {
  const I = {...DEFAULTS, ...raw};
  for (const [k,v] of Object.entries(DEFAULTS)) if (typeof v === 'number') {
    const n = raw[k] == null || raw[k] === '' ? v : Number(raw[k]), [lo,hi] = BOUNDS[k] || [0,1e9];
    I[k] = Number.isFinite(n) ? Math.max(lo,Math.min(hi,n)) : v;
  }
  I.conv = Object.fromEntries(Object.entries(DEFAULTS.conv).map(([k,v])=>[k,Math.max(0,Math.min(100,Number(raw.conv?.[k] ?? v)||0))]));
  I.mix = raw.mix && typeof raw.mix === 'object' ? Object.fromEntries(FEEDSTOCKS.map(f=>[f.id,Math.max(0,Math.min(100,+raw.mix[f.id] || 0))])) : {napier:I.napierShare};
  I.napierShare = I.mix.napier || 0;
  I.evidence = raw.evidence && typeof raw.evidence === 'object' ? {...raw.evidence} : {};
  I.feedstockRates = raw.feedstockRates && typeof raw.feedstockRates === 'object' ? {...raw.feedstockRates} : {};
  I.supply = Object.fromEntries(FEEDSTOCKS.map(f=>{const q=raw.supply?.[f.id];return [f.id,q&&typeof q==='object'?{...q,...(Array.isArray(q.months)?{months:[...new Set(q.months.map(Number).filter(m=>Number.isInteger(m)&&m>=1&&m<=12))].sort((a,b)=>a-b)}:{}),...(Array.isArray(q.monthlyWeights)&&q.monthlyWeights.length===12?{monthlyWeights:q.monthlyWeights.map(v=>Number.isFinite(+v)?Math.max(0,+v):0)}:{})}:{}];}));
  I.farmParcels = Array.isArray(raw.farmParcels) ? raw.farmParcels.slice(0,30).filter(p=>Number.isFinite(+p.lat)&&Number.isFinite(+p.lon)&&Math.abs(+p.lat)<=90&&Math.abs(+p.lon)<=180).map(p=>({...p,acres:Math.max(0,+p.acres||0),irrigableAcres:Math.max(0,Math.min(+p.acres||0,+p.irrigableAcres||0))})) : [];
  I.competingByFeed = raw.competingByFeed && typeof raw.competingByFeed === 'object' ? Object.fromEntries(Object.entries(raw.competingByFeed).filter(([,v]) => Number.isFinite(+v)).map(([k,v]) => [k, Math.max(0, Math.min(100, +v))])) : {};
  I.canalMonths = Array.isArray(raw.canalMonths) ? raw.canalMonths.filter(x=>Number.isInteger(+x)&&+x>=1&&+x<=12).map(Number) : [];
  I.powerConfirmed = raw.powerConfirmed === true;
  I.waterLevelKnown = raw.waterLevelKnown === true;
  I.roadVerified = raw.roadVerified === true;
  I.floodMitigation = raw.floodMitigation === true;
  if (!I.floodMitigation) I.floodMitigationCapexCr = 0;
  else if (!(raw.manualOverrides?.floodMitigationCapexCr) && !(I.floodMitigationCapexCr > 0)) {
    const M = FLOOD_MITIGATION;
    I.floodMitigationCapexCr = (M.platformRaiseM * M.plantFootprintAcres * M.fillLakhPerAcreMetre) / 100;
  }
  I.pipelineTarget=['cgd','trunk'].includes(raw.pipelineTarget)?raw.pipelineTarget:'trunk';
  I.deliveryMode = ['cascade','cgd','trunk','interim'].includes(raw.deliveryMode) ? raw.deliveryMode : 'cascade';
  // Price and energy basis follow the scheme unless entered by the user. A value equal to the scheme it
  // was last derived from is still a derived value, so changing the scheme updates it.
  const mo = raw.manualOverrides || {}, prev = PRICE_SCHEMES[raw.priceDerivedFrom];
  I.priceScheme = PRICE_SCHEMES[raw.priceScheme] ? raw.priceScheme : DEFAULT_PRICE_SCHEME;
  const scheme = PRICE_SCHEMES[I.priceScheme];
  const oldDefault = Object.entries(LEGACY_PRICE).every(([k,v]) => +raw[k] === v && !mo[k]);
  for (const [k,sk] of Object.entries(SCHEME_FIELDS)) {
    const blank = raw[k] == null || raw[k] === '', unchanged = prev && +raw[k] === prev[sk];
    if (!mo[k] && (blank || oldDefault || unchanged)) I[k] = scheme[sk];
  }
  I.priceDerivedFrom = I.priceScheme;
  I.priceBasisCorrected = oldDefault || raw.priceBasisCorrected === true;
  I.plantState = STATE_INCENTIVE[raw.plantState] ? raw.plantState : '';
  I.offtakeArrangement = OFFTAKE_ARRANGEMENTS.includes(raw.offtakeArrangement) ? raw.offtakeArrangement : 'none';
  if (!mo.deliveryCreditKg) I.deliveryCreditKg = routeCredits(I).selected;
  return I;
}
/** Competition allocation for one feed, %: its own automatic value, else the global input. */
export const competingPct = (I, feedId) => Number.isFinite(I.competingByFeed?.[feedId]) ? I.competingByFeed[feedId] : I.competingSupplyPct;
/** Share of project life spent on interim cascade before steady pipeline (Model 8.4.1). */
export function interimFraction(I) {
  const days = Math.max(1, Number(I?.days) || 330);
  const years = Math.max(1, Number(I?.years) || 15);
  const interimDays = Math.max(0, Number(I?.interimDays) || 0);
  return interimDays / (days * years);
}
/** Compression/transport payment per route, ₹/kg. A user-entered credit applies to every route. */
export function routeCredits(I) {
  const manual = I.manualOverrides?.deliveryCreditKg === true;
  const pipeRoute = I.deliveryMode === 'cgd' || I.deliveryMode === 'trunk' ? I.deliveryMode : I.pipelineTarget;
  // Model 8.1: transport payment summed per outlet distance band (set by estimation.js); null keeps one slab at the weighted km.
  const perOutlet = !manual && INCLUDE_DELIVERY_PAY && Number.isFinite(I.cascadeTransportPayKg) ? I.cascadeTransportPayKg : null;
  const auto = route => INCLUDE_DELIVERY_PAY ? deliveryCredit(route, I.roadKm, undefined, route === 'cascade' ? perOutlet : null) : 0;
  const cascade = manual ? I.deliveryCreditKg : auto('cascade'), pipeline = manual ? I.deliveryCreditKg : auto(pipeRoute);
  const fraction = interimFraction(I);
  const selected = I.deliveryMode === 'cascade' ? cascade : I.deliveryMode === 'interim' ? fraction * cascade + (1 - fraction) * pipeline : pipeline;
  // Transport payment share of the credit (cascade only): kept in the downside, handbook cl. 3.2.3.
  const tp = route => manual || !INCLUDE_DELIVERY_PAY || !TRANSPORT_PAY_ROUTES.includes(route) ? 0 : route === 'cascade' && perOutlet != null ? perOutlet : transportPay(I.roadKm);
  const tCascade = tp('cascade'), tSelected = I.deliveryMode === 'cascade' ? tCascade : I.deliveryMode === 'interim' ? fraction * tCascade : 0;
  return {cascade,pipeline,selected,manual,transportSelected:tSelected};
}
/** Central GOBARdhan assistance and state capital incentive, ₹ crore. plf = achieved plant load factor (0–1). */
export function capitalAid(raw, plantCapexCr = null, plf = null) {
  const I = normaliseInputs(raw), A = CENTRAL_AID;
  plantCapexCr ??= I.plantCapexCr; plf ??= I.utilisationPct / 100;
  const liquidGasShare = FEEDSTOCKS.filter(f => f.liquid).reduce((s,f) => s + (I.mix[f.id] || 0), 0) / 100;
  const eligibleTpd = A.liquidFeedExcluded && liquidGasShare > A.liquidFeedMaxShare ? 0 : I.tpd;
  const machineryCapexCr = I.machineryCapexCr > 0 ? I.machineryCapexCr : MACHINERY_SHARE.value * plantCapexCr;
  const mainAid = A.mainCrPerTpd * eligibleTpd, machineryAid = Math.min(A.machineryShare * machineryCapexCr, A.machineryCapCrPerTpd * eligibleTpd);
  const central = Math.min(mainAid + machineryAid, A.projectCapCr);
  const {full, zero} = A.finalTranchePlf, finalFactor = plf >= full ? 1 : plf <= zero ? 0 : (plf - zero) / (full - zero);
  const shares = A.tranches.map((s,i) => i === A.tranches.length - 1 ? s * finalFactor : s);
  const tranches = shares.map((s,i) => ({monthFromCod: A.trancheMonthsFromCod[i] ?? I.subsidyDelayMonths, share: s, cr: central * s}));
  const S = STATE_INCENTIVE[I.plantState], fci = plantCapexCr + I.landCapexCr;
  const stateTotal = S && I.tpd >= (S.minTpd || 0) ? Math.min(S.fciShare * fci, S.capCrPerTpd * I.tpd) : 0;
  return {eligibleTpd, liquidGasShare, machineryCapexCr, mainAid, machineryAid, central, finalFactor, centralReceived: central * shares.reduce((a,b) => a + b, 0), tranches,
    state: I.plantState || null, stateTotal, stateAnnual: S ? stateTotal / S.years : 0, stateYears: S?.years || 0};
}
export function needs(raw) {
  const I=normaliseInputs(raw), napierTpd=I.tpd*I.napierShare/100, tDay=napierTpd*I.napierRatio, tYr=tDay*I.days;
  const acres=tYr/I.napierYield/(1-I.loss/100), priceKg=I.priceMmbtu*I.energyMmbtuKg;
  const kwhDay=I.tpd*1000*I.kwhPerKg, averageKw=kwhDay/24, loadFactor=I.loadFactor, powerFactor=I.powerFactor, peakKw=averageKw/loadFactor;
  // Model 8.4 Phase A2: contracted demand = 130 kVA × TPD (workbook); else peak/PF.
  const m84=activeModelVersion(I.scoringModel)===MODEL_81_VERSION;
  const kva=m84&&MARGA_15TPD?.power?.contractedKvaPerTpd ? MARGA_15TPD.power.contractedKvaPerTpd*I.tpd : (I.contractedKva>0?I.contractedKva:peakKw/powerFactor);
  return {napierTpd,tDay,tYr,acres,otherTpd:I.tpd-napierTpd,priceKg,revenueCr:I.tpd*1000*I.days*priceKg/1e7,kwhDay,kva,averageKw,peakKw,loadFactor,powerFactor,
    powerCostCr:kwhDay*I.days*I.tariff/1e7,powerDemandCostCr:kva*I.demandChargeKvaMonth*12/1e7,waterM3Day:I.tpd*I.waterPerTpd,trucks:Math.ceil(tDay/10)};
}
export function crf(rate,years) {return rate===0 ? 1/years : rate*(1+rate)**years/((1+rate)**years-1);}
export function delivery(raw,N=needs(raw)) {
  const I=normaliseInputs(raw), dayKg=I.tpd*1000*I.utilisationPct/100, annualKg=dayKg*I.days, capitalFactor=crf(I.interestPct/100,I.years);
  const trips=I.cascadePayloadKg>0 ? Math.ceil(dayKg/I.cascadePayloadKg) : null;
  const cascadeKnown=trips!=null && I.roadKm>0 && (I.truckKmRate>0||I.tripFixedCost>0);
  const credit=routeCredits(I);
  const m84=activeModelVersion(I.scoringModel)===MODEL_81_VERSION;
  // Haul and fleet cost before compression energy and payments; per one-way km it is the average cost of distance.
  // Model 8.4 score path: workbook logistics hire (1.5 + 0.08×km); truck-by-truck build-up stays in the detail view only.
  const cascadeHaulTruckKg=cascadeKnown ? (trips*(2*I.roadKm*I.truckKmRate+I.tripFixedCost)*I.days+I.cascadeAnnualCost)/annualKg : null;
  const cascadeHaulKg=m84&&I.roadKm>0 ? cascadeLogisticsInrPerKg(I.roadKm) : cascadeHaulTruckKg;
  const compressionEnergyKg=I.compressionKwhKg*I.tariff;
  // Gross cost-to-serve before GAIL payments (Model 8.2 scoring basis for the delivery factor).
  const cascadeGrossKg=cascadeHaulKg!=null ? cascadeHaulKg+compressionEnergyKg : null;
  const cascade=cascadeGrossKg!=null ? cascadeGrossKg-credit.cascade : null;
  // Model 8.1/8.2: handbook connectivity aid on the CGD spur pipe (not the skid). Standalone trunk only when trunkStandaloneAid is true.
  const pipeInr=I.pipelineKm*I.pipelineRateLakhKm*1e5;
  const m82=activeModelVersion(I.scoringModel)===MODEL_81_VERSION;
  const trunkAidOn=m82&&I.pipelineTarget==='trunk'&&GAIL_OFFTAKE.trunkStandaloneAid&&(I.tpd||0)>(GAIL_OFFTAKE.trunkStandaloneMinTpd??10);
  const aidOn=m82&&(I.pipelineTarget==='cgd'||trunkAidOn);
  const pipelineAidInr=aidOn?cgdConnectivityAid(I.pipelineKm,pipeInr):0;
  const pipelineCapital=pipeInr+I.injectionSkidLakh*1e5-pipelineAidInr;
  const pipelineKnown=I.pipelineKm>0&&I.pipelineRateLakhKm>0&&I.injectionSkidLakh>0;
  const pipelineCapitalKg=pipelineKnown?pipelineCapital*capitalFactor/annualKg:null;
  const pipelineGrossKg=pipelineKnown ? pipelineCapitalKg+I.pipelineAnnualLakh*1e5/annualKg+compressionEnergyKg : null;
  const pipeline=pipelineKnown ? pipelineGrossKg-credit.pipeline : null;
  // Model 8.4.1: interim = life-share blend of cascade then steady pipeline (not min(1, interimDays/days)).
  const fraction=interimFraction(I);
  const selectedGross=I.deliveryMode==='cascade'?cascadeGrossKg:I.deliveryMode==='interim'?(cascadeGrossKg!=null&&pipelineGrossKg!=null?fraction*cascadeGrossKg+(1-fraction)*pipelineGrossKg:null):pipelineGrossKg;
  const selected=I.deliveryMode==='cascade'?cascade:I.deliveryMode==='interim'?(cascade!=null&&pipeline!=null?fraction*cascade+(1-fraction)*pipeline:null):pipeline;
  const pipelineShare=I.deliveryMode==='cascade'?0:I.deliveryMode==='interim'?1-fraction:1;
  const selectedCapital=selected==null?null:pipelineShare*(pipelineCapitalKg||0);
  const cascadeCash=cascade;
  const pipelineCash=pipeline==null?null:pipeline-(pipelineCapitalKg||0);
  return {cascade,cascadeHaulKg,cascadeGrossKg,pipelineAidInr,pipeline,pipelineGrossKg,pipelineCapitalKg,selected,selectedGross,selectedCapital,selectedCash:selected==null?null:selected-selectedCapital,cascadeCash,pipelineCash,interimFraction:fraction,pipelineShare,credit,selectedCredit:credit.selected,trips,vehicles:trips&&I.cascadeCycleHours>0?Math.ceil(trips*I.cascadeCycleHours/24):null,pipelineCapital,annualKg,dayKg,
    warnings:['Road/pipeline routes and operator acceptance require verification.',!I.roadVerified&&'Road km are unverified.',I.deliveryMode==='trunk'&&'Cluster members, pressure, allocation and commissioning date require agreement.'].filter(Boolean)};
}
export function supplyPlan(raw) {
  const I=normaliseInputs(raw), N=needs(I), sum=Object.values(I.mix).reduce((a,b)=>a+b,0), issues=[];
  if(Math.abs(sum-100)>0.01)issues.push(`Gas shares total ${sum.toFixed(1)}%; set them to 100%.`);
  const feeds=FEEDSTOCKS.filter(f=>(I.mix[f.id]||0)>0).map(f=>{
    const gasShare=I.mix[f.id]/100, ratio=f.id==='napier'?I.napierRatio:f.t_per_tpd_cbg, loss=f.id==='napier'?I.loss:(f.storage_loss_pct||0), netT=I.tpd*gasShare*ratio*I.days;
    const purchaseT=netT/(1-loss/100), quote=I.feedstockRates[f.id]||{};
    const price=quote.price==null?f.price_inr_per_t:Math.max(0,+quote.price||0), haul=Math.max(0,+quote.haul||0), km=Math.max(0,+quote.km||0);
    const gross=Math.max(0,Number.isFinite(+I.supply[f.id]?.annualT)?+I.supply[f.id].annualT:0), available=gross*(1-competingPct(I,f.id)/100)/I.safetyFactor;
    const own=f.id==='napier'?I.ownFarmSharePct/100:0;
    const derivedCost=purchaseT*(price+haul*km)*(1-own)+(f.id==='napier'?N.acres*own*I.farmCostAcreYr:0);
    const cost=f.id==='napier'&&I.planningEstimate&&own===0&&Number.isFinite(I.procurementSummary?.annualNapierCost)?I.procurementSummary.annualNapierCost:derivedCost;
    if(gross<=0)issues.push(`${f.name}: free supply not entered.`);
    if(gross>0&&available<purchaseT)issues.push(`${f.name}: annual supply below requirement after reserve/competition.`);
    const months=Array.isArray(I.supply[f.id]?.months)?I.supply[f.id].months:f.months_available;
    const storageMonths=Math.max(0,12-months.length)/2;
    const cappedPurchase=Math.min(purchaseT,available),weights=Array.from({length:12},(_,m)=>months.includes(m+1)?(I.supply[f.id]?.monthlyWeights?.[m]??1):0),weightSum=weights.reduce((a,b)=>a+b,0);
    if(weightSum===0)issues.push(`${f.name}: no harvest months available.`);
    const purchases=weights.map(w=>weightSum?cappedPurchase*w/weightSum:0);
    return {...f,gasShare,ratio,netT,purchaseT,price,haul,km,cost:cost+purchaseT*I.storageCostTMonth*storageMonths,available,months,purchases,annualPurchasedT:weightSum?cappedPurchase:0,coverage:weightSum?(gross>0?available/purchaseT:null):0,quoteConfirmed:quote.confirmed===true};
  });
  const known=feeds.length>0&&feeds.every(f=>f.coverage!=null), coverage=known?Math.min(...feeds.map(f=>f.coverage)):null;
  const monthly=Array.from({length:12},(_,m)=>{
    let buy=0,use=0;for(const f of feeds){use+=f.purchaseT/12; buy+=f.purchases[m];}
    return {month:m+1,buy,use};
  });
  // Separate inventories: one feedstock cannot cancel a shortage of another.
  const stocks=feeds.map(f=>{let balance=0,min=0,max=0;for(let m=0;m<12;m++){balance+=f.purchases[m]-f.annualPurchasedT/12;min=Math.min(min,balance);max=Math.max(max,balance);}return {id:f.id,openingStockT:-min,peakStockT:max-min,annualShortfallT:Math.max(0,f.purchaseT-f.annualPurchasedT),purchases:f.purchases};});
  return {feeds,issues,coverage,monthly,stocks,annualCost:feeds.reduce((s,f)=>s+f.cost,0),openingStockT:stocks.reduce((s,x)=>s+x.openingStockT,0),peakStockT:stocks.reduce((s,x)=>s+x.peakStockT,0),annualShortfallT:stocks.reduce((s,x)=>s+x.annualShortfallT,0),valid:Math.abs(sum-100)<0.01,
    confidence:feeds.length>0&&feeds.every(f=>f.quoteConfirmed)&&known?'User confirmed':'Assumptions / benchmarks'};
}

export function waterPlan(raw,rain) {
  const I=normaliseInputs(raw),N=needs(I);
  const testedDaily=I.boreYieldLpm*60*I.pumpHours*I.seasonalFactor/1000;
  const plantAvailable=(I.manualOverrides?.waterSupplyM3Day||I.evidence.water)?I.waterSupplyM3Day:(I.waterSupplyM3Day||testedDaily);
  const farmAcres=I.farmParcels.reduce((s,p)=>s+p.irrigableAcres,0);
  const irrigationMm=rain?Array.from({length:12},(_,m)=>Math.max(0,(rain.monthlyEt0?.[m]??rain.et0/12)-.7*(rain.monthly?.[m]??rain.mean/12))/I.irrigationEfficiency).reduce((a,b)=>a+b,0):null;
  const irrigationYr=irrigationMm==null?null:irrigationMm*4.046856*N.acres;
  const monthly=rain?Array.from({length:12},(_,m)=>{const rainMm=rain.monthly?.[m]??rain.mean/12,et0=rain.monthlyEt0?.[m]??rain.et0/12;const grossMm=Math.max(0,et0-0.7*rainMm)/I.irrigationEfficiency;return {month:m+1,rainMm,et0,grossM3:grossMm*4.046856*N.acres,canalAvailable:I.canalMonths.includes(m+1)};}):[];
  return {monthly,demand:N.waterM3Day,available:plantAvailable,deficit:Math.max(0,N.waterM3Day-plantAvailable),bores:testedDaily>0?Math.ceil(N.waterM3Day/testedDaily):null,
    storageDays:I.waterStorageM3/N.waterM3Day,farmAcres,irrigationMm,irrigationYr:monthly.length?monthly.reduce((s,m)=>s+m.grossM3,0):irrigationYr,
    farmBores:testedDaily>0&&irrigationYr!=null?Math.ceil(Math.max(...monthly.map(m=>m.grossM3/30.4))/testedDaily):null};
}
// Digestate → saleable FOM (after solids recovery to FCO moisture), capped by local demand.
export function digestateBalance(I,F=supplyPlan(I),u=I.utilisationPct/100){
  const digestateT=(F.feeds||[]).reduce((s,f)=>s+f.netT*(DIGESTATE_MASS[f.id]??DIGESTATE_MASS.default),0)*u;
  const recovery=FOM_MARKET.solidsRecovery??1, moistureMax=FOM_MARKET.fomMoistureMaxPct??70;
  const potentialFomT=digestateT*recovery;
  const fomDemandT=I.fomAgriAcres*FOM_MARKET.tPerAcreYr*FOM_MARKET.uptakeShare;
  const coverage=I.fomAgriAcres>0&&potentialFomT>0?fomDemandT/potentialFomT:null;
  const soldFomT=coverage==null?0:Math.min(potentialFomT,fomDemandT);
  const disposalT=coverage!=null&&coverage<1?(1-Math.min(1,coverage))*potentialFomT:0;
  const price=FOM_MARKET.priceInrPerT??0, mda=FOM_MARKET.mdaSupportInrPerT??0, processing=FOM_MARKET.processingCostInrPerT??0;
  const netPerT=price+mda-processing;
  const fomNetAnnual=soldFomT*netPerT;
  return {
    digestateT,digestateTDay:digestateT/Math.max(1,I.days*u),fomDemandT,coverage,disposalT,disposalAnnual:disposalT*DISPOSAL_INR_T,
    radiusKm:FOM_MARKET.radiusKm,agriAcres:I.fomAgriAcres,solidsRecovery:recovery,fomMoistureMaxPct:moistureMax,
    potentialFomT,soldFomT,priceInrPerT:price,mdaSupportInrPerT:mda,processingCostInrPerT:processing,netPerT,fomNetAnnual,
  };
}
export function economics(raw,{computeBreakEven=true}={}) {
  const I=normaliseInputs(raw),N=needs(I),F=supplyPlan(I),factor=crf(I.interestPct/100,I.years);
  const plantCapital=(I.plantCapexCr+I.landCapexCr+I.preopCr+(I.floodMitigation?I.floodMitigationCapexCr:0))*1e7,powerCapital=(I.connectionKm*I.lineLakhKm+I.powerFixedLakh)*1e5,waterCapital=I.waterCapexLakh*1e5;
  const fixedFarming=N.acres*I.ownFarmSharePct/100*I.farmCostAcreYr;
  // Base case = full top-line price of a 100% successful project: no allowance is deducted. The quality/settlement allowance and the
  // buyer-credit allowance are applied once, in the downside only.
  const netPriceKg=N.priceKg,allowPriceKg=N.priceKg*(1-I.salesDeductionPct/100),downCreditKg=I.planningEstimate?allowPriceKg*I.creditLossPct/100:0,financeDays=Math.max(0,I.buyerPaymentDays-I.farmerPaymentDays)+I.seasonalBufferDays;
  // State incentive paid over its payout years, converted to an equal annual value over the recovery period.
  const rate=I.interestPct/100,aid=capitalAid(I);
  const stateEqAnnual=aid.stateYears?aid.stateAnnual*1e7*crf(rate,I.years)/crf(rate,aid.stateYears):0;
  // Interest during construction (the cash-flow model capitalises its own, so this stays out of fundedCapitalCr).
  const idcCapital=Math.max(0,plantCapital+powerCapital+waterCapital-aid.centralReceived*1e7)*I.debtSharePct/100*rate*PROJECT_COST.idcShareOfYear;
  const at=util=>{
    const u=util/100,D=delivery({...I,utilisationPct:util}),kg=D.annualKg,DG=digestateBalance(I,F,u);
    const feedAnnual=(F.annualCost-fixedFarming)*u+fixedFarming;
    const financeAnnual=I.planningEstimate?feedAnnual*financeDays/365*I.interestPct/100:0;
    const creditCostKg=0;
    const costs={procurementFinance:financeAnnual/kg,creditAllowance:creditCostKg,feedstock:feedAnnual/kg,power:I.kwhPerKg*I.tariff+N.kva*I.demandChargeKvaMonth*12/kg,
      delivery:D.selected,water:(N.waterM3Day*I.days*u*I.waterPriceM3+waterCapital*factor)/kg,
      labour:I.labourLakhYr*1e5/kg,maintenance:I.maintenanceLakhYr*1e5/kg,other:I.otherOpexLakhYr*1e5/kg,capital:(plantCapital+powerCapital+idcCapital)*factor/kg,
      digestateDisposal:DG.disposalT>0?DG.disposalAnnual/kg:null};
    const known=Object.values(costs).filter(v=>v!=null).reduce((s,v)=>s+v,0);
    const pipelineFraction=I.deliveryMode==='cascade'?0:I.deliveryMode==='interim'?1-interimFraction(I):1;
    const pipelineRecovery=D.pipelineCapital*factor*pipelineFraction;
    const capitalAnnual=(plantCapital+powerCapital+waterCapital+idcCapital)*factor+pipelineRecovery;
    // Model 8.3/8.4: FOM net income unless the user overrides manureNetLakhYr. 8.4 uses workbook 3.2 kg FOM/kg CBG.
    const m84=activeModelVersion(I.scoringModel)===MODEL_81_VERSION;
    const margaFomKg=m84?fomNetInrPerKg():null;
    const manureAnnual=I.manualOverrides?.manureNetLakhYr?I.manureNetLakhYr*1e5*u:(margaFomKg!=null?margaFomKg*kg:(DG.fomNetAnnual||0));
    const netManure=manureAnnual/kg;
    const fomSalesKg=netManure>0?-netManure:null;
    const cashCost=known-capitalAnnual/kg,annualCash=kg*(netPriceKg+netManure-cashCost);
    const waterCapitalKg=waterCapital*factor/kg,powerEnergyKg=I.kwhPerKg*I.tariff,powerDemandKg=N.kva*I.demandChargeKvaMonth*12/kg;
    const breakdown={
      cash:{feedstock:costs.feedstock,powerEnergy:powerEnergyKg,powerDemand:powerDemandKg,delivery:D.selectedCash,water:costs.water-waterCapitalKg,labour:costs.labour,maintenance:costs.maintenance,other:costs.other,creditAllowance:creditCostKg,digestateDisposal:costs.digestateDisposal,fomSales:fomSalesKg},
      financing:{procurementWorkingCapital:costs.procurementFinance},
      capital:{plantAndPower:costs.capital,waterWorks:waterCapitalKg,pipelineAndInjection:D.selectedCapital??0},
    };
    const total=g=>Object.values(g).reduce((s,v)=>s+(v??0),0);
    // FOM sales is a revenue line shown under cash; exclude it from cash-operating total so costKg stays gas-side.
    const cashOperatingKg=total(breakdown.cash)-(fomSalesKg??0);
    // Downside: price, feed, power and (8.4) load-factor −10 pts or (legacy) yield stress; pipeline delay spread over project life.
    const fixedKg=costs.capital+waterCapitalKg+(D.selectedCapital??0)+costs.labour+costs.maintenance+costs.other+powerDemandKg;
    const lfPts=DOWNSIDE.loadFactorPts, lfShock=m84&&Number.isFinite(lfPts);
    // Load-factor −10 pts at steady 90% → util 80%: fixed cost per kg rises by 90/80 − 1.
    const utilFrac=Math.max(0.01,u), utilStressed=lfShock?Math.max(0.01,utilFrac+lfPts):utilFrac;
    const yieldPenaltyKg=lfShock?fixedKg*(utilFrac/utilStressed-1):fixedKg*(1/(1+(DOWNSIDE.yield||0))-1);
    const grossGap=D.cascade!=null&&D.pipeline!=null?Math.max(0,(D.cascade+(D.credit?.cascade??0))-(D.pipeline+(D.credit?.pipeline??0))):0;
    const pipelineDelayKg=grossGap*DOWNSIDE.pipelineDelayMonths/12/I.years*pipelineFraction;
    // Shocks are combined as the root of the sum of squares of their rupee impacts, each scaled by that ratio (independent P90-size deviations).
    const impacts=[-allowPriceKg*DOWNSIDE.price,costs.feedstock*DOWNSIDE.feed,costs.power*DOWNSIDE.power,yieldPenaltyKg],impactSum=impacts.reduce((a,b)=>a+b,0);
    const shockScale=DOWNSIDE.combine==='root_sum_square'&&impactSum>0?Math.sqrt(impacts.reduce((a,b)=>a+b*b,0))/impactSum:1;
    const lostCreditKg=D.selectedCredit-(DOWNSIDE.keepTransportPay?D.credit.transportSelected||0:0);
    const shockedPriceKg=allowPriceKg*(1+DOWNSIDE.price*shockScale);
    // Model 8.1–8.3: downside realisation also cannot sit above the GAIL sync price. Model 8.4: syncPriceFloor81 false.
    const sync=PRICE_SCHEMES.sync_gail, syncFloorKg=sync.inrPerMmbtu*sync.mmbtuPerKg*(1-I.salesDeductionPct/100);
    const downsidePriceKg=m84&&DOWNSIDE.syncPriceFloor81!==false?Math.min(shockedPriceKg,syncFloorKg):shockedPriceKg;
    const downsideKg=downsidePriceKg+netManure-(known+downCreditKg+costs.feedstock*DOWNSIDE.feed*shockScale+costs.power*DOWNSIDE.power*shockScale)-yieldPenaltyKg*shockScale-lostCreditKg-pipelineDelayKg;
    return {D,kg,costs,breakdown,cashOperatingKg,financingKg:total(breakdown.financing),capitalKg:total(breakdown.capital),known,netManure,cashCost,annualCash,capitalAnnual,feedAnnual,financeAnnual,creditCostKg,DG,downside:{marginKg:downsideKg,priceKg:downsidePriceKg,allowPriceKg,creditKg:downCreditKg,shockScale,lostCreditKg,yieldPenaltyKg,pipelineDelayKg},annualProfit:kg*(netPriceKg+netManure-known)+stateEqAnnual};
  };
  const A=at(I.utilisationPct),{D,kg,costs,known,netManure,cashCost,annualCash,capitalAnnual}=A;
  const gaps=[];
  if(!F.valid)gaps.push('feedstock shares');if(F.confidence!=='User confirmed'||(F.coverage??0)<1||F.annualShortfallT>0)gaps.push('feedstock supply / quotes');
  if(D.selected==null)gaps.push('delivery quote');if(!I.plantCapexCr)gaps.push('EPC capital');if(!I.powerFixedLakh&&!I.lineLakhKm)gaps.push('power connection quote');
  if(!I.waterPriceM3&&!I.waterCapexLakh)gaps.push('water cost');if(I.ownFarmSharePct>0&&!I.farmCostAcreYr)gaps.push('own farming cost');if(!I.labourLakhYr)gaps.push('labour');if(!I.maintenanceLakhYr)gaps.push('maintenance');
  const complete=!gaps.length,estimated=I.planningEstimate===true,displayable=F.valid&&(complete||estimated);
  const projectCapital=plantCapital+powerCapital+waterCapital+(I.deliveryMode==='cascade'?0:D.pipelineCapital);
  // Central assistance (or an entered grant) reduces debt and equity; tranches after COD are funded by a bridge loan.
  const userGrant=I.manualOverrides?.grantsCr===true||I.grantsCr>0;
  const aidCr=Math.min(projectCapital/1e7,userGrant?I.grantsCr:aid.centralReceived),shareSum=aid.tranches.reduce((s,t)=>s+t.share,0)||1;
  const aidSchedule=aid.tranches.map(t=>({monthFromCod:t.monthFromCod,cr:aidCr*t.share/shareSum}));
  const preCodAidCr=aidSchedule.filter(t=>t.monthFromCod<=0).reduce((s,t)=>s+t.cr,0);
  const debt=Math.max(0,projectCapital-aidCr*1e7)*I.debtSharePct/100,debtService=debt*crf(I.interestPct/100,I.loanYears);
  const upfrontCr=(projectCapital+I.workingCapitalCr*1e7)/1e7,stateCreditKg=stateEqAnnual/kg;
  // Solve annualised profit at fixed nameplate design. Utilities scale with output;
  // fixed labour, owned farms, demand charges and infrastructure remain payable.
  let breakEven=null;
  if(computeBreakEven&&displayable&&D.selected!=null&&at(100).annualProfit>=0){
    let lo=1,hi=100;if(at(lo).annualProfit>=0)hi=lo;
    else for(let n=0;n<11;n++){const mid=(lo+hi)/2;if(at(mid).annualProfit>=0)hi=mid;else lo=mid;}
    breakEven=hi;
  }
  return {costs,breakdown:A.breakdown,cashOperatingKg:A.cashOperatingKg,financingKg:A.financingKg,capitalKg:A.capitalKg,partialCost:known,costKg:displayable?known:null,marginKg:displayable?netPriceKg+netManure-known+stateCreditKg:null,estimated,complete,gaps,annualCash,debtService,
    dscr:displayable&&debtService>0?annualCash/debtService:null,downsideMargin:displayable?A.downside.marginKg:null,downside:A.downside,digestate:A.DG,
    breakEvenUtilPct:breakEven,capitalRecoveryAnnual:capitalAnnual,cashOpexAnnual:cashCost*kg,annualProfit:displayable?A.annualProfit:null,annualFeedstockCost:A.feedAnnual,annualKg:kg,
    upfrontCr,fundedCapitalCr:projectCapital/1e7,idcCr:idcCapital/1e7,netFundedCr:projectCapital/1e7-aidCr,debtCr:debt/1e7,peakEquityCr:upfrontCr-debt/1e7-aidCr,subsidyBridgeCr:aidCr-preCodAidCr,
    capitalAid:aid,aidCr,aidSource:userGrant?'entered grant':'modelled central assistance',aidSchedule,stateCreditKg,stateEqAnnualCr:stateEqAnnual/1e7,deliveryCreditKg:D.selectedCredit,deliveryCredit:D.credit,priceScheme:I.priceScheme,priceBasisCorrected:I.priceBasisCorrected,
    priceKg:netPriceKg,grossPriceKg:N.priceKg,priceStack:priceStack(I,N.priceKg,A.downside),financeDays,financeCostKg:A.financeAnnual/kg,creditCostKg:A.creditCostKg,procurement:I.procurementSummary};
}
// Monthly least-cost allocation from entered free supply. This is an indicative allocation, not a digester recipe.
export function suggestMix(raw) {
  const I=normaliseInputs(raw),target=I.tpd*I.days;
  let remaining=target;const mix={},used=[];
  const choices=FEEDSTOCKS.map(f=>{const q=I.feedstockRates[f.id]||{},ratio=f.id==='napier'?I.napierRatio:f.t_per_tpd_cbg,loss=f.id==='napier'?I.loss:(f.storage_loss_pct||0),tonnes=(+I.supply[f.id]?.annualT||0)*(1-competingPct(I,f.id)/100)/I.safetyFactor;
    const gas=tonnes*(1-loss/100)/ratio,cost=(q.price==null?f.price_inr_per_t:+q.price||0)+(+q.haul||0)*(+q.km||0);
    return {f,gas,cost:cost*ratio/(1-loss/100)};}).filter(x=>x.gas>0).sort((a,b)=>a.cost-b.cost);
  for(const x of choices){const take=Math.min(remaining,x.gas,target*(x.f.max_share_of_mix??1));if(take<=0)continue;mix[x.f.id]=+(100*take/target).toFixed(2);remaining-=take;used.push(x.f.id);}
  if(remaining>target*0.001)return {feasible:false,shortfallTpd:remaining/I.days,mix,reason:'Insufficient entered free supply after reserve and mix limits.'};
  const last=used.at(-1);if(last)mix[last]+=100-Object.values(mix).reduce((a,b)=>a+b,0);
  const mass=FEEDSTOCKS.map(f=>({f,tonnes:(mix[f.id]||0)/100*(f.id==='napier'?I.napierRatio:f.t_per_tpd_cbg)}));const total=mass.reduce((s,x)=>s+x.tonnes,0);
  if(mass.some(x=>x.tonnes>0 && x.tonnes/total>(x.f.max_share_of_mix??1)+0.001))return {feasible:false,mix,reason:'Lowest-cost allocation violates a benchmark wet-weight mix limit. Set a compatible mix with your EPC.'};
  return {feasible:true,mix,reason:'Lowest entered annual delivered costs; verify monthly storage, BMP and biological compatibility.'};
}
