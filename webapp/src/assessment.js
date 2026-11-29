// Shared evaluation for the live card, saved-site recalculation and counterfactual scenarios.
import {estimateSite} from './estimation.js';
import {needs,supplyPlan,waterPlan,delivery,economics} from './engine.js';
import {siteScore,decide,nearestGW} from './sitescore.js';
import {sensitivity} from './sensitivity.js';
export function evaluateSite(raw,live={},analysis={},research=null,{withSensitivity=false}={}){
 const estimate=estimateSite(raw,live,analysis,research),I=estimate.inputs,N=needs(I),F=supplyPlan(I),W=waterPlan(I,estimate.weather),C=economics(I,{computeBreakEven:false});
 const habitat=live.osm?.parts?.places?.ok?Math.min(live.osm.villages?.[0]?.d??Infinity,live.osm.residential?.[0]?.d??Infinity):Infinity;
 const powerOptions=[...(live.osm?.lines||[]),...(live.osm?.substations||[])].map(x=>({d:x.d,voltageKv:x.voltage_kv,suitable:[...(x.voltages_kv||[]),x.voltage_kv].some(v=>v===11||v===33)}));
 const scoreInputs={analysis,estimates:estimate,tpd:I.tpd,days:I.days,deliveryMode:I.deliveryMode,pipelineTarget:I.pipelineTarget,pipelineLeadMonths:I.pipelineLeadMonths,interimDays:I.interimDays,needAcres:N.acres,napierAble25:estimate.potentialAcres,gw:nearestGW(live.gw),gwCat:live.gw?.category,waterM3Day:N.waterM3Day,waterSupplyM3Day:W.available,
  villageKm:Number.isFinite(habitat)?habitat:null,setbackKm:I.setbackKm,mixValid:F.valid,economics:C,deliveryCostKg:delivery(I).selected,priceKg:C.priceKg,powerOptions,powerConfirmed:I.powerConfirmed,evidence:I.evidence,
  feedCoverage:F.coverage==null?null:(I.farmParcels.length&&N.acres>0?Math.min(F.coverage,W.farmAcres/N.acres):F.coverage),offtakeCoverage:I.acceptedTpd>0||I.evidence.offtake?I.acceptedTpd/I.tpd:null};
 const score=siteScore(scoreInputs),decision=decide(score,scoreInputs,{acres:N.acres,kva:N.kva});
 const A={estimate,inputs:I,needs:N,supply:F,water:W,economics:C,scoreInputs,score,decision};
 if(withSensitivity)A.sensitivity=sensitivity(A);
 return A;
}
