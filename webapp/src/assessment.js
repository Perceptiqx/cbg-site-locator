// Shared evaluation for the live card, saved-site recalculation and counterfactual scenarios.
import {estimateSite} from './estimation.js';
import {needs,supplyPlan,waterPlan,delivery,economics,normaliseInputs} from './engine.js';
import {siteScore,decide,nearestGW,floodGate} from './sitescore.js';
import {sensitivity} from './sensitivity.js';
import {routeInputs} from './saved-assessments.js';
import {investmentCase} from './cashflow.js';
import {displayRouteLabel} from './route-label.js';
import {attachObservedFlood} from './observed-flood.js';
import OBSERVED_FLOODS from '../public/data/observed_floods.json' with { type: 'json' };
import {habitationDistance} from './habitation.js';
import {nearestAllWeatherKm,autoFloodPlatform} from './site-gates.js';
import {coverAt} from './land-intelligence.js';
import {FLOOD_GATE, SITE_SCORE_WEIGHTS} from './config/model-config.js';
import {normaliseLivePayload} from './missing-data.js';
import {evaluateRoutes, resolveRouteId} from './logistics/route-engine.js';
import {inputsForRoute} from './logistics/route-costs.js';
import {siteWorksInrPerKg} from './location-cost.js';
export const ROUTES=['cascade','cgd','trunk'];

const fin = Number.isFinite;
const W = SITE_SCORE_WEIGHTS || { economics: 30, offtake: 25, feedstock: 25, water: 12, power: 8 };

/** Full economics on each delivery route. Model 8.7: no interim; hide routes >150 km. */
export function routeEconomics(I,C=economics(I,{computeBreakEven:false})){
 const modes=['cascade','cgd','trunk'];
 return modes.map(mode=>{
  const R=mode===I.deliveryMode&&!I.routeCost?I:routeInputs(I,{deliveryMode:mode}),E=mode===I.deliveryMode&&!I.routeCost?C:economics(R,{computeBreakEven:false}),D=delivery(R);
  const distanceKm=mode==='cascade'?R.roadKm:R.pipelineKm;
  return {mode,costKg:E.costKg,marginKg:E.marginKg,downsideMargin:E.downsideMargin,deliveryKg:D.selected,deliveryGrossKg:D.selectedGross,creditKg:D.selectedCredit,stateCreditKg:E.stateCreditKg,feedKg:E.costs.feedstock,powerKg:E.costs.power,capitalKg:E.costs.capital,
   leadMonths:mode==='cascade'?0:R.pipelineLeadMonths,distanceKm,worksCr:mode==='cascade'?0:D.pipelineCapital/1e7,
   interimDays:null,interimFraction:null,hidden:Number.isFinite(distanceKm)&&distanceKm>150};
 }).filter(r=>!r.hidden);
}

/** Force a route-plan option as chosen and recompute offtake certainty for scoring. */
function forceRoutePlan(plan, option) {
  if (!plan || !option) return plan;
  const dayKg = (option.kgDayPipeline || 0) + (option.kgDayCascade || 0);
  const pipeShare = dayKg > 0 ? (option.kgDayPipeline || 0) / dayKg : 0;
  const casShare = dayKg > 0 ? (option.kgDayCascade || 0) / dayKg : 0;
  const certainty = fin(option.certainty)
    ? option.certainty
    : pipeShare * (plan.offtake?.pipelineCertainty ?? 1) + casShare * (plan.offtake?.cascadeCertainty ?? 0.8);
  let gate = 'green';
  const placeable = option.placeableShare ?? 0;
  if (placeable < 0.6) gate = 'red';
  else if (placeable < 1 - 1e-9) gate = 'amber';
  return {
    ...plan,
    options: (plan.options || []).map(o => ({ ...o, chosen: o.id === option.id })),
    chosen: { ...option, chosen: true },
    offtake: {
      ...(plan.offtake || {}),
      placeableShare: placeable,
      certainty,
      score25: 25 * certainty,
      gate,
      pipeShare,
      cascadeShare: casShare,
    },
  };
}

/** Economics of the score-basis route — Model 9.1 uses shared route-cost lines (incl. blends). */
export function basisEconomicsOf(I,C,score){
 const mode=score?.strategy?.bestRoute;
 const routeId=score?.strategy?.routeOptionId || I.route;
 // What-if portfolio basis wins over a concrete routeOptionId from the engine pick.
 if(mode==='portfolio'&&score.strategy?.portfolio){
  const P=score.strategy.portfolio,R=P.route||{};
  return {...C,marginKg:P.baseMarginKg??R.marginKg,downsideMargin:P.downsideMarginKg??R.downsideMargin,costKg:R.costKg??C.costKg,costs:{...C.costs,delivery:R.deliveryKg??C.costs?.delivery,feedstock:R.feedKg??C.costs?.feedstock,power:R.powerKg??C.costs?.power,capital:R.capitalKg??C.costs?.capital},basisRoute:mode};
 }
 if(routeId && routeId !== 'best'){
  const R=inputsForRoute(I, routeId);
  if(R.routeCost) return {...economics(R,{computeBreakEven:false}),basisRoute:mode||R.deliveryMode,routeId};
 }
 if(mode&&mode!==I.deliveryMode){
  const R=routeInputs(I,{deliveryMode:mode});
  return {...economics(R,{computeBreakEven:false}),basisRoute:mode};
 }
 return {...C,basisRoute:mode||I.deliveryMode||null,routeId:routeId||null};
}

/** Inputs for the score-basis route — used for economics, sensitivity, investment case and power kVA. */
export function basisInputsOf(I,score){
 const mode=score?.strategy?.bestRoute;
 if(mode==='portfolio'){
  const members=score.strategy.portfolio?.members||[];
  const pick=members.find(m=>m.mode==='trunk')||members.find(m=>m.mode==='cgd')||members[0];
  const deliveryMode=pick?.mode||I.pipelineTarget||'trunk';
  return deliveryMode===I.deliveryMode?I:routeInputs(I,{deliveryMode});
 }
 const routeId=score?.strategy?.routeOptionId || (I.route && I.route !== 'best' ? I.route : null);
 if(routeId){
  const R=inputsForRoute(I, routeId);
  if(R.routeCost) return R;
 }
 if(!mode||mode===I.deliveryMode)return I;
 return routeInputs(I,{deliveryMode:mode});
}

/**
 * Model 9.1: rows for eligible pure modes + the chosen route (and near-ties).
 * Full option list stays on routePlan.options; this array carries score/money/loan fields.
 */
export function buildRouteRows({
  I, routePlan, scoreInputsBase, flipsIf, F,
}) {
  const eligible = (routePlan?.options || []).filter(o => o.eligible && fin(o.annualMarginCr));
  if (!eligible.length) return [];
  const chosenId = routePlan?.chosen?.id;
  // Pure modes + the chosen route only (full list remains on routePlan.options).
  const keep = [];
  for (const id of ['trunk', 'cgd', 'cascade']) {
    const hit = eligible.find(o => o.id === id);
    if (hit) keep.push(hit);
  }
  const chosen = eligible.find(o => o.id === chosenId);
  if (chosen && !keep.some(o => o.id === chosen.id)) keep.push(chosen);

  const analysis = I.analysis || scoreInputsBase.analysis;
  return keep.map(opt => {
    const RI = inputsForRoute(I, opt.id, { analysis, stations: I.cascadeStations });
    const E = economics(RI, { computeBreakEven: false });
    const plan = forceRoutePlan(routePlan, opt);
    const scoreInputs = {
      ...scoreInputsBase,
      deliveryMode: RI.deliveryMode,
      economics: E,
      routes: F.valid ? routeEconomics(RI, E) : [],
      routePlan: plan,
      deliveryCostKg: delivery(RI).selected,
      priceKg: E.priceKg,
    };
    const S = siteScore(scoreInputs);
    const inv = investmentCase(RI);
    const costPts = S.parts?.economics?.v != null ? +(S.parts.economics.v * (W.economics || 30)).toFixed(1) : null;
    const gasPts = S.parts?.offtake?.v != null ? +(S.parts.offtake.v * (W.offtake || 25)).toFixed(1) : null;
    const exact = S.parts && S.weights
      ? Object.entries(S.parts).reduce((s, [k, p]) => s + (p.v == null ? 0 : (S.weights[k] || 0) * p.v), 0)
      : null;
    const scoreOut = fin(exact) ? +exact.toFixed(1) : (S.score ?? null);
    return {
      id: opt.id,
      label: displayRouteLabel(opt) || opt.label || opt.option,
      mode: opt.mode,
      pipelineMode: opt.pipelineMode || null,
      kgDayPipeline: opt.kgDayPipeline || 0,
      kgDayCascade: opt.kgDayCascade || 0,
      cascadeStations: opt.cascadeStations || 0,
      costPts,
      gasPts,
      siteScore: scoreOut,
      margin: E.marginKg,
      badYearMargin: E.downside?.badYear?.marginKg ?? E.downsideMargin,
      surplus: fin(E.annualProfit) ? E.annualProfit / 1e7 : opt.annualMarginCr,
      totalBuild: E.upfrontCr,
      baseLoanCover: inv?.baseDebtCover ?? null,
      badYearLoanCover: inv?.badYearDebtCover ?? null,
      certainty: opt.certainty,
      flipsIf: flipsIf || routePlan?.flipsIf || [],
      chosen: !!opt.chosen,
      annualMarginCr: opt.annualMarginCr,
      routeEngineMarginKg: opt.marginKg,
      deliveryNetKg: RI.routeCost?.deliveryNetKg ?? E.costs?.delivery ?? null,
      gailPayKg: RI.routeCost?.gailPayKg ?? E.deliveryCreditKg ?? null,
      deliveryGrossKg: RI.routeCost?.deliveryGrossKg ?? null,
      connectionCapexCr: RI.routeCost?.connectionCapexCr ?? null,
    };
  });
}

export function evaluateSite(raw,live={},analysis={},research=null,{withSensitivity=false}={}){
 live=normaliseLivePayload(live);
 analysis=analysis&&typeof analysis==='object'?analysis:{};
 let estimate=estimateSite(raw,live,analysis,research),I=estimate.inputs;
 I.landDataStep=live.land?.byRadius?'live':'estimate';
 estimate.coverage.land=I.landDataStep;
 // Honour caller route selector (default 'best').
 I.route = raw?.route == null || raw.route === '' ? (I.route || 'best') : String(raw.route);
 const habitatMapped=habitationDistance(analysis.pt,live);
 const habitatFallback=Number.isFinite(analysis.habitation?.km)?analysis.habitation
  :Number.isFinite(raw?.villageKm??I.villageKm)?{km:+(raw.villageKm??I.villageKm),basis:raw?.setbackBasis||analysis.habitation?.basis||I.setbackBasis||'place',name:analysis.habitation?.name}
  :null;
 const habitatInfo=habitatMapped.km!=null?habitatMapped:(habitatFallback||habitatMapped);
 const habitat=habitatInfo.km!=null?habitatInfo.km:Infinity;
 const powerOptions=[...(live.osm?.lines||[]),...(live.osm?.substations||[])].map(x=>({d:x.d,voltageKv:x.voltage_kv,suitable:[...(x.voltages_kv||[]),x.voltage_kv].some(v=>v===11||v===33)}));
 const roadAccessKm=Number.isFinite(raw?.roadAccessKm)?+raw.roadAccessKm:nearestAllWeatherKm(live.osm);
 const pinLandClass=Number.isFinite(raw?.pinLandClass)?+raw.pinLandClass
  :Number.isFinite(live.landcoverAtPin?.class)?+live.landcoverAtPin.class
  :(analysis.pt?coverAt(analysis.pt,live.land):null);
 const floodRaw=(()=>{const f=live.flood||analysis.flood||(live.err?.flood?{error:live.err.flood}:null);if(!f||f.error)return f;const pt=analysis.pt;return pt?attachObservedFlood({...f},pt,OBSERVED_FLOODS):f;})();
 // Model 8.5: auto platform capex on flood review/fail unless HFL marked safe.
 const prelimFlood=floodGate(floodRaw,I.evidence?.flood,FLOOD_GATE,{mitigation:false,inputs:I});
 const platform=autoFloodPlatform({...I,hflSafe:raw?.hflSafe===true},prelimFlood);
 if(platform.floodMitigation&&!I.floodMitigation){
  I=normaliseInputs({...I,floodMitigation:true,floodMitigationCapexCr:platform.floodMitigationCapexCr,manualOverrides:{...I.manualOverrides},route:I.route});
  estimate={...estimate,inputs:I};
 }
 const N=needs(I),F=supplyPlan(I),Wplan=waterPlan(I,estimate.weather);
 // Seed economics on the estimated delivery mode (route-independent lines for the route engine).
 const C0=economics(I,{computeBreakEven:false});
 const flood=floodRaw?{...floodRaw,floodMitigation:I.floodMitigation===true}:floodRaw;
 I.habitationKm=Number.isFinite(habitat)?habitat:null;
 I.habitationBasis=habitatInfo.basis||null;
 I.tapRoadKm=I.tapRoadKm??estimate.inputs?.tapRoadKm;
 const worksForPlan=siteWorksInrPerKg({...I,economics:C0},{roadAccessKm,floodReview:false});
 let routePlan=evaluateRoutes({
  ...I,analysis,economics:C0,priceKg:C0.priceKg,siteWorksKg:worksForPlan.inrPerKg,
  cascadeStations:I.cascadeStations||estimate.inputs?.cascadeStations,
  pipelineReadyYear:I.pipelineReadyYear??estimate.inputs?.pipelineReadyYear,
 });
 // Resolve I.route → concrete option id ('best' keeps engine pick).
 const selectedId=resolveRouteId(I.route, routePlan);
 const selectedOpt=(routePlan.options||[]).find(o=>o.id===selectedId)||routePlan.chosen;
 if(selectedOpt && routePlan.chosen?.id !== selectedOpt.id){
  routePlan=forceRoutePlan(routePlan, selectedOpt);
 }
 I.routePlan=routePlan;
 I.route=I.route||'best';

 I.analysis=analysis;
 // Money on the selected route (shared cost lines — fixes blend→trunk fallback).
 const basisSeed=selectedOpt ? inputsForRoute(I, selectedOpt.id, { analysis, stations: I.cascadeStations }) : I;
 const C=economics(basisSeed,{computeBreakEven:false});
 const legacyRoutes=F.valid?routeEconomics(basisSeed,C):[];

 const scoreInputsBase={analysis,estimates:estimate,landDataStep:I.landDataStep,scoringModel:I.scoringModel,routeWeights:I.routeWeights,tpd:I.tpd,days:I.days,deliveryMode:basisSeed.deliveryMode,pipelineTarget:basisSeed.pipelineTarget||I.pipelineTarget,pipelineLeadMonths:I.pipelineLeadMonths,interimDays:0,ownPlantId:I.ownPlantId,ownProjectIds:I.ownProjectIds,competingSupplyPct:I.competingSupplyPct,competingByFeed:I.competingByFeed,needAcres:N.acres,napierAble25:estimate.potentialAcres,gw:nearestGW(live.gw),gwCat:live.gw?.category,waterM3Day:N.waterM3Day,waterSupplyM3Day:Wplan.available,
  villageKm:Number.isFinite(habitat)?habitat:null,setbackKm:I.setbackKm,setbackBasis:habitatInfo.basis,habitation:habitatInfo,habitationKm:I.habitationKm,habitationBasis:I.habitationBasis,tapRoadKm:I.tapRoadKm,mixValid:F.valid,economics:C,routes:legacyRoutes,routePlan,deliveryCostKg:delivery(basisSeed).selected,priceKg:C.priceKg,powerOptions,powerConfirmed:I.powerConfirmed,evidence:I.evidence,
  evidenceFactorProofs:I.evidenceFactorProofs||null,confirmedFactorIds:I.confirmedFactorIds||null,
  feedCoverage:F.coverage==null?null:(I.farmParcels.length&&N.acres>0?Math.min(F.coverage,Wplan.farmAcres/N.acres):F.coverage),offtakeCoverage:I.acceptedTpd>0||I.evidence.offtake?I.acceptedTpd/I.tpd:null,offtakeArrangement:I.offtakeArrangement,utilisationPct:I.utilisationPct,floodMitigation:I.floodMitigation===true,
  flood,land:live.land||null,osm:live.osm||null,buildings:live.buildings||null,habitationCells:live.osm?.habitation||live.habitation||live.overture?.habitation||null,overture:live.overture||null,roadAccessKm,pinLandClass,hflSafe:raw?.hflSafe===true,interestPct:I.interestPct,years:I.years,siteWorksKg:worksForPlan.inrPerKg,route:I.route};

 const score=siteScore(scoreInputsBase);
 // Attach route option id so basis helpers keep blends (not trunk fallback).
 if(score.strategy&&selectedOpt){
  score.strategy.routeOptionId=selectedOpt.id;
  // Do not override a what-if portfolio basis.
  if(score.strategy.bestRoute!=='portfolio'){
    score.strategy.bestRoute=selectedOpt.mode==='blend'?(selectedOpt.pipelineMode||'blend'):selectedOpt.mode;
  }
  // Keep selectedRoute as the user's planned deliveryMode (not I.route='best').
  score.strategy.selectedRoute=I.deliveryMode||null;
 }
 const basisRoute=score.strategy?.bestRoute||basisSeed.deliveryMode||null;
 const basisInputs=basisSeed.routeCost?basisSeed:basisInputsOf({...I,...basisSeed,route:selectedOpt?.id||I.route},score);
 // Portfolio what-if overrides blend/selected money; otherwise prefer shared routeCost lines.
 const basisEconomics=basisRoute==='portfolio'
  ?basisEconomicsOf(I,C,score)
  :basisSeed.routeCost
   ?{...C,basisRoute,routeId:selectedOpt?.id||null}
   :basisEconomicsOf(I,C,score);
 const basisNeeds=needs(basisInputs);
 scoreInputsBase.basisEconomics=basisEconomics;
 scoreInputsBase.basisRoute=basisEconomics.basisRoute||basisRoute;
 scoreInputsBase.basisInputs=basisInputs;
 const investment=investmentCase(basisInputs);
 scoreInputsBase.investment=investment?.ok?{minDscrP90:investment.scenarios?.stress?.minDscrPostRamp??investment.scenarios?.stress?.minDscr,minDscrPostRampStress:investment.scenarios?.stress?.minDscrPostRamp}:null;

 // Per-route table (pure modes + chosen / near-tie blends).
 const routes=buildRouteRows({
  I, routePlan, scoreInputsBase, flipsIf: routePlan.flipsIf, F,
 });
 for(const r of routes) r.chosen = r.id === (selectedOpt?.id);

 // Plan money = user deliveryMode when manually pinned and different from selected; else selected/best.
 const manualPlan=I.manualOverrides?.deliveryMode===true;
 const planMode=I.deliveryMode;
 const planDiffers=manualPlan&&planMode&&selectedOpt&&selectedOpt.id!==planMode
  &&!(selectedOpt.mode===planMode&&!String(selectedOpt.id).startsWith('blend-'));
 let planEconomics=C;
 if(planDiffers){
  const planSeed=inputsForRoute(
   {...I,routeCost:null,route:planMode},
   planMode,
   {analysis,stations:I.cascadeStations},
  );
  planEconomics=economics(planSeed,{computeBreakEven:false});
 }

 const decision=decide(score,scoreInputsBase,{acres:N.acres,kva:basisNeeds.kva,stressMinDscr:scoreInputsBase.investment?.minDscrPostRampStress??scoreInputsBase.investment?.minDscrP90});
 const A={
  estimate,inputs:{...I,route:I.route,routePlan},
  needs:{...N,kva:basisNeeds.kva,kwhDay:basisNeeds.kwhDay,averageKw:basisNeeds.averageKw,peakKw:basisNeeds.peakKw},
  supply:F,water:Wplan,
  economics:planEconomics,planEconomics,
  basisRoute:scoreInputsBase.basisRoute,basisInputs,basisEconomics,basisNeeds,
  scoreInputs:scoreInputsBase,score,decision,
  autoFloodPlatform:platform,roadAccessKm,pinLandClass,investment,
  routes,routePlan,selectedRouteId:selectedOpt?.id||null,
 };
 if(withSensitivity){
  A.sensitivity=sensitivity({...A,economics:basisEconomics,inputs:basisInputs,estimate:{...estimate,inputs:basisInputs}});
 }
 return A;
}
