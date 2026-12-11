// Shared evaluation for the live card, saved-site recalculation and counterfactual scenarios.
import {estimateSite} from './estimation.js';
import {needs,supplyPlan,waterPlan,delivery,economics,normaliseInputs} from './engine.js';
import {siteScore,decide,nearestGW,floodGate} from './sitescore.js';
import {sensitivity} from './sensitivity.js';
import {routeInputs} from './saved-assessments.js';
import {investmentCase} from './cashflow.js';
import {attachObservedFlood} from './observed-flood.js';
import OBSERVED_FLOODS from '../public/data/observed_floods.json' with { type: 'json' };
import {habitationDistance} from './habitation.js';
import {nearestAllWeatherKm,autoFloodPlatform} from './site-gates.js';
import {coverAt} from './land-intelligence.js';
import {FLOOD_GATE} from './config/model-config.js';
import {normaliseLivePayload} from './missing-data.js';
import {evaluateRoutes} from './logistics/route-engine.js';
import {siteWorksInrPerKg} from './location-cost.js';
export const ROUTES=['cascade','cgd','trunk'];
/** Full economics on each delivery route. Model 8.7: no interim; hide routes >150 km. */
export function routeEconomics(I,C=economics(I,{computeBreakEven:false})){
 const modes=['cascade','cgd','trunk'];
 return modes.map(mode=>{
  const R=mode===I.deliveryMode?I:routeInputs(I,{deliveryMode:mode}),E=mode===I.deliveryMode?C:economics(R,{computeBreakEven:false}),D=delivery(R);
  const distanceKm=mode==='cascade'?R.roadKm:R.pipelineKm;
  return {mode,costKg:E.costKg,marginKg:E.marginKg,downsideMargin:E.downsideMargin,deliveryKg:D.selected,deliveryGrossKg:D.selectedGross,creditKg:D.selectedCredit,stateCreditKg:E.stateCreditKg,feedKg:E.costs.feedstock,powerKg:E.costs.power,capitalKg:E.costs.capital,
   leadMonths:mode==='cascade'?0:R.pipelineLeadMonths,distanceKm,worksCr:mode==='cascade'?0:D.pipelineCapital/1e7,
   interimDays:null,interimFraction:null,hidden:Number.isFinite(distanceKm)&&distanceKm>150};
 }).filter(r=>!r.hidden);
}
/** Economics of the score-basis route (bestRoute / portfolio), not necessarily the user's planned deliveryMode. */
export function basisEconomicsOf(I,C,score){
 const mode=score?.strategy?.bestRoute;
 if(mode==='portfolio'&&score.strategy?.portfolio){
  const P=score.strategy.portfolio,R=P.route||{};
  return {...C,marginKg:P.baseMarginKg??R.marginKg,downsideMargin:P.downsideMarginKg??R.downsideMargin,costKg:R.costKg??C.costKg,costs:{...C.costs,delivery:R.deliveryKg??C.costs?.delivery,feedstock:R.feedKg??C.costs?.feedstock,power:R.powerKg??C.costs?.power,capital:R.capitalKg??C.costs?.capital},basisRoute:mode};
 }
 if(mode&&mode!==I.deliveryMode){
  const R=routeInputs(I,{deliveryMode:mode});
  return {...economics(R,{computeBreakEven:false}),basisRoute:mode};
 }
 return {...C,basisRoute:mode||I.deliveryMode||null};
}
/** Inputs for the score-basis route — used for economics, sensitivity, investment case and power kVA. */
export function basisInputsOf(I,score){
 const mode=score?.strategy?.bestRoute;
 if(!mode||mode===I.deliveryMode)return I;
 if(mode==='portfolio'){
  const members=score.strategy.portfolio?.members||[];
  const pick=members.find(m=>m.mode==='trunk')||members.find(m=>m.mode==='cgd')||members[0];
  const deliveryMode=pick?.mode||I.pipelineTarget||'trunk';
  return deliveryMode===I.deliveryMode?I:routeInputs(I,{deliveryMode});
 }
 return routeInputs(I,{deliveryMode:mode});
}
export function evaluateSite(raw,live={},analysis={},research=null,{withSensitivity=false}={}){
 live=normaliseLivePayload(live);
 analysis=analysis&&typeof analysis==='object'?analysis:{};
 let estimate=estimateSite(raw,live,analysis,research),I=estimate.inputs;
 I.landDataStep=live.land?.byRadius?'live':'estimate';
 estimate.coverage.land=I.landDataStep;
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
  I=normaliseInputs({...I,floodMitigation:true,floodMitigationCapexCr:platform.floodMitigationCapexCr,manualOverrides:{...I.manualOverrides}});
  estimate={...estimate,inputs:I};
 }
 const N=needs(I),F=supplyPlan(I),W=waterPlan(I,estimate.weather),C=economics(I,{computeBreakEven:false});
 const routes=F.valid?routeEconomics(I,C):[];
 const flood=floodRaw?{...floodRaw,floodMitigation:I.floodMitigation===true}:floodRaw;
 I.habitationKm=Number.isFinite(habitat)?habitat:null;
 I.habitationBasis=habitatInfo.basis||null;
 I.tapRoadKm=I.tapRoadKm??estimate.inputs?.tapRoadKm;
 // Model 9.0 route engine (pipeline / cascade / blend) — needs economics + analysis on the inputs bag.
 const worksForPlan=siteWorksInrPerKg({...I,economics:C},{roadAccessKm,floodReview:false});
 const routePlan=evaluateRoutes({
  ...I,analysis,economics:C,priceKg:C.priceKg,siteWorksKg:worksForPlan.inrPerKg,
  cascadeStations:I.cascadeStations||estimate.inputs?.cascadeStations,
  pipelineReadyYear:I.pipelineReadyYear??estimate.inputs?.pipelineReadyYear,
 });
 I.routePlan=routePlan;
 const scoreInputs={analysis,estimates:estimate,landDataStep:I.landDataStep,scoringModel:I.scoringModel,routeWeights:I.routeWeights,tpd:I.tpd,days:I.days,deliveryMode:I.deliveryMode,pipelineTarget:I.pipelineTarget,pipelineLeadMonths:I.pipelineLeadMonths,interimDays:0,ownPlantId:I.ownPlantId,ownProjectIds:I.ownProjectIds,competingSupplyPct:I.competingSupplyPct,competingByFeed:I.competingByFeed,needAcres:N.acres,napierAble25:estimate.potentialAcres,gw:nearestGW(live.gw),gwCat:live.gw?.category,waterM3Day:N.waterM3Day,waterSupplyM3Day:W.available,
  villageKm:Number.isFinite(habitat)?habitat:null,setbackKm:I.setbackKm,setbackBasis:habitatInfo.basis,habitation:habitatInfo,habitationKm:I.habitationKm,habitationBasis:I.habitationBasis,tapRoadKm:I.tapRoadKm,mixValid:F.valid,economics:C,routes,routePlan,deliveryCostKg:delivery(I).selected,priceKg:C.priceKg,powerOptions,powerConfirmed:I.powerConfirmed,evidence:I.evidence,
  feedCoverage:F.coverage==null?null:(I.farmParcels.length&&N.acres>0?Math.min(F.coverage,W.farmAcres/N.acres):F.coverage),offtakeCoverage:I.acceptedTpd>0||I.evidence.offtake?I.acceptedTpd/I.tpd:null,offtakeArrangement:I.offtakeArrangement,utilisationPct:I.utilisationPct,floodMitigation:I.floodMitigation===true,
  flood,land:live.land||null,osm:live.osm||null,roadAccessKm,pinLandClass,hflSafe:raw?.hflSafe===true,interestPct:I.interestPct,years:I.years,siteWorksKg:worksForPlan.inrPerKg};
 const score=siteScore(scoreInputs);
 const basisRoute=score.strategy?.bestRoute||I.deliveryMode||null;
 const basisInputs=basisInputsOf(I,score);
 const basisEconomics=basisEconomicsOf(I,C,score);
 const basisNeeds=needs(basisInputs);
 scoreInputs.basisEconomics=basisEconomics;
 scoreInputs.basisRoute=basisEconomics.basisRoute||basisRoute;
 scoreInputs.basisInputs=basisInputs;
 const investment=investmentCase(basisInputs);
 scoreInputs.investment=investment?.ok?{minDscrP90:investment.scenarios?.stress?.minDscrPostRamp??investment.scenarios?.stress?.minDscr,minDscrPostRampStress:investment.scenarios?.stress?.minDscrPostRamp}:null;
 // Re-score verdict with stress DSCR available (score parts unchanged).
 const decision=decide(score,scoreInputs,{acres:N.acres,kva:basisNeeds.kva,stressMinDscr:scoreInputs.investment?.minDscrPostRampStress??scoreInputs.investment?.minDscrP90});
 const A={estimate,inputs:I,needs:{...N,kva:basisNeeds.kva,kwhDay:basisNeeds.kwhDay,averageKw:basisNeeds.averageKw,peakKw:basisNeeds.peakKw},supply:F,water:W,economics:C,planEconomics:C,basisRoute:scoreInputs.basisRoute,basisInputs,basisEconomics,basisNeeds,scoreInputs,score,decision,autoFloodPlatform:platform,roadAccessKm,pinLandClass,investment};
 if(withSensitivity){
  A.sensitivity=sensitivity({...A,economics:basisEconomics,inputs:basisInputs,estimate:{...estimate,inputs:basisInputs}});
 }
 return A;
}
