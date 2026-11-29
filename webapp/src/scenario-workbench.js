import {normaliseInputs} from './engine.js';
import {evaluateSite} from './assessment.js';
const SIZE_FIELDS=['plantCapexCr','machineryCapexCr','labourLakhYr','maintenanceLakhYr','otherOpexLakhYr','workingCapitalCr','powerFixedLakh','waterCapexLakh','waterStorageM3','cascadeAnnualCost','cascadeCycleHours','farmCostAcreYr'];
const ROUTE_FIELDS=['pipelineKm','pipelineRateLakhKm','injectionSkidLakh','pipelineAnnualLakh','pipelineLeadMonths','compressionKwhKg','deliveryCreditKg','interimDays'];
export function scenarioInputs(raw,tpd,mode){
 const I=normaliseInputs(structuredClone(raw)),reset=[];I.manualOverrides={...I.manualOverrides};
 const resize=tpd!==I.tpd,routeChanged=mode!==I.deliveryMode;
 for(const field of [...(resize?SIZE_FIELDS:[]),...(routeChanged?ROUTE_FIELDS:[])])if(I.manualOverrides[field]){delete I.manualOverrides[field];reset.push(field);}
 if(resize)I.powerConfirmed=false;
 if(routeChanged){I.evidence={...I.evidence,offtake:false};I.acceptedTpd=0;I.offtakeArrangement='none';I.roadVerified=false;}
 I.tpd=tpd;I.deliveryMode=mode;I.pipelineTarget=mode==='cgd'?'cgd':'trunk';I.estimationVersion='scenario-5.0';
 return {inputs:I,reset,resize,routeChanged};
}
export async function buildScenarioRows(raw,live,analysis,research,{signal,current=()=>true}={}){
 const capacities=[...new Set([10,12,15,20,normaliseInputs(raw).tpd])].sort((a,b)=>a-b),rows=[];
 for(const tpd of capacities){
  signal?.throwIfAborted();if(!current())return null;
  for(const mode of ['cascade','cgd','trunk']){
   const S=scenarioInputs(raw,tpd,mode),A=evaluateSite(S.inputs,live,analysis,research),I=A.inputs,C=A.economics;
   const sufficient=A.supply.feeds.length>0&&A.supply.feeds.every(f=>(f.coverage??0)>=1);
   const candidate=mode==='cascade'?Number.isFinite(analysis.cng?.d)||Number.isFinite(analysis.mother?.d):A.estimate.pipelineCandidate;
   const failures=A.score.gates.filter(g=>g.ok===false).map(g=>g.text),warnings=[...failures,...(!sufficient?['Feedstock gap after reserve']:[]),...(!candidate?['No mapped network lead for this route']:[]),...(C.marginKg<0?['Negative full-cost margin']:[])];
   rows.push({id:`${tpd}:${mode}`,tpd,mode,score:A.score.score,scoreRange:A.score.range,confidence:A.decision.confidence,costKg:C.costKg,marginKg:C.marginKg,downsideMargin:C.downsideMargin,dscr:C.dscr,upfrontCr:C.upfrontCr,acres:A.needs.acres,waterM3Day:A.needs.waterM3Day,kva:A.needs.kva,feedCoverage:A.supply.coverage,routeKm:mode==='cascade'?I.roadKm:I.pipelineKm,status:warnings.length?'Constraint / gap':'Provisional',warnings,resetQuotes:S.reset,inputs:I,eligible:!warnings.length&&Number.isFinite(C.costKg)});
  }
  // Yield between capacities so map interactions and cancellation remain responsive.
  await new Promise(resolve=>setTimeout(resolve,0));
 }
 if(!current()||signal?.aborted)return null;
 const viable=rows.filter(r=>r.eligible),lowest=viable.length?Math.min(...viable.map(r=>r.costKg)):null;
 for(const r of rows)r.lowestModelCost=lowest!=null&&Math.abs(r.costKg-lowest)<.001;
 return rows;
}
export const scenarioSummaries=rows=>rows.map(({inputs,...summary})=>summary);
