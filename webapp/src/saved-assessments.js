/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
import {ESTIMATION_VERSION,activeModelVersion} from './estimation.js';
import {normaliseInputs,economics,interimFraction} from './engine.js';
import {processLoad} from './power-load.js';
import {MARGA_15TPD} from './config/model-config.js';
const finite=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
export function scenarioProfile(raw){
 const I=normaliseInputs(raw);
 return JSON.stringify([I.tpd,I.days,I.utilisationPct,I.deliveryMode,I.pipelineTarget,I.priceMmbtu,I.energyMmbtuKg,Object.entries(I.mix).filter(([,v])=>v>0).sort(([a],[b])=>a.localeCompare(b))]);
}
export function savedAssessment(site,now=Date.now(),{expectedVersion=activeModelVersion()}={}){
 const snap=site.snapshot||{},I=site.inputs||snap.inputs,date=Date.parse(snap.assessedAt),version=snap.estimation?.version||snap.modelVersion||'Legacy / unknown';
 const validDate=Number.isFinite(date)&&date<=now+3600000,ageHours=validDate?Math.max(0,(now-date)/3600000):null;
 const modelCurrent=version===expectedVersion,fresh=ageHours!=null&&ageHours<=24;
 const failed=Array.isArray(snap.gates)?snap.gates.filter(g=>g.ok===false).map(g=>g.text):[];
 const C=snap.economics||{};if(finite(C.marginKg)!=null&&C.marginKg<0)failed.push('Negative base margin');
 const constraints=Array.isArray(snap.constraints)?snap.constraints.map(c=>c?.text).filter(Boolean):[];
 const gaps=Array.isArray(snap.gaps)?snap.gaps.filter(Boolean):[];
 const topBlocker=failed[0]||constraints[0]||gaps[0]||null;
 const status=!validDate?'No dated assessment':!modelCurrent?'Older model — reassess':!fresh?'Over 24 hours — refresh':failed.length?'Constraint in saved assessment':'Current screening snapshot';
 const coverage=snap.estimation?.coverage||{},observed=['land','groundwater','power','weather'].filter(k=>coverage[k]===true).length;
 return {score:finite(snap.score),scoreRange:Array.isArray(snap.estimation?.scoreRange)?snap.estimation.scoreRange:null,costKg:finite(C.costKg),marginKg:finite(C.marginKg),downsideMargin:finite(C.downsideMargin),dscr:finite(C.dscr),upfrontCr:finite(C.upfrontCr),feedCoverage:finite(I?.procurementSummary?.coverage),
  cashKg:finite(C.cashOperatingKg),financingKg:finite(C.financingKg),capitalKg:finite(C.capitalKg),priceKg:finite(C.priceKg),workingCapitalCr:finite(I?.workingCapitalCr),deliveryMode:I?.deliveryMode||null,partScores:Object.fromEntries(Object.entries(snap.parts||{}).map(([k,p])=>[k,finite(p?.v)!=null?Math.round(p.v*100):null])),bestRoute:snap.strategy?.bestRoute||null,bestRouteMarginKg:finite(snap.strategy?.routes?.find(r=>r.mode===snap.strategy?.bestRoute)?.marginKg),
  equityNpvCr:finite(snap.investment?.equityNpvCr),equityIrr:finite(snap.investment?.equityIrr),minDscrP90:finite(snap.investment?.minDscrP90),investmentDecision:snap.investment?.decision||null,
  investigate:snap.investigate||null,evidenceIndex:finite(snap.evidenceIndex?.value),unresolvedRange:Array.isArray(snap.estimation?.unresolvedRange)?snap.estimation.unresolvedRange:null,
  confidence:snap.confidence||'Unknown',decision:snap.decision||'Reassess site',topBlocker,assessedAt:snap.assessedAt||'',model:version,ageHours,status,observed,failed,current:modelCurrent&&fresh,rankable:modelCurrent&&fresh&&!failed.length&&finite(snap.score)!=null,profile:I?scenarioProfile(I):null,inputs:I};
}
export function comparisonStatus(assessments){
 const profiles=new Set(assessments.map(a=>a.profile).filter(Boolean)),sameProfile=profiles.size===1&&assessments.every(a=>a.profile);
 const allCurrent=assessments.every(a=>a.current);
 return {sameProfile,allCurrent,canRank:sameProfile&&allCurrent,message:!sameProfile?'Different plant capacities, recipes, delivery modes or commercial assumptions: no shared winner is highlighted.':!allCurrent?'Some assessments are missing, outdated or from an older model. Reopen and explicitly save those sites before ranking.':'Matching scenarios and recent model snapshots; compare economics and remaining evidence alongside scores.'};
}
export function importSiteRecords(fc,existing=[]){
 if(fc?.type!=='FeatureCollection'||!Array.isArray(fc.features)||fc.features.length>100)throw new Error('Import a GeoJSON collection with at most 100 saved sites');
 const ids=new Set(existing.map(s=>s.id)),sites=[];let skipped=0;
 for(const f of fc.features){const c=f?.geometry?.coordinates,p=f?.properties;
  if(f?.geometry?.type!=='Point'||!Array.isArray(c)||c.length<2||!c.slice(0,2).every(Number.isFinite)||Math.abs(c[0])>180||Math.abs(c[1])>90||!p||typeof p!=='object'){skipped++;continue;}
  const id=typeof p.id==='string'&&p.id?p.id.slice(0,160):'user-'+crypto.randomUUID();if(ids.has(id)){skipped++;continue;}ids.add(id);
  sites.push({id,name:typeof p.name==='string'?p.name.slice(0,240):'Imported site',notes:typeof p.notes==='string'?p.notes.slice(0,6000):'',inputs:p.inputs&&typeof p.inputs==='object'?normaliseInputs(p.inputs):undefined,snapshot:p.snapshot&&typeof p.snapshot==='object'?p.snapshot:undefined,liveSnapshots:p.liveSnapshots&&typeof p.liveSnapshots==='object'?p.liveSnapshots:undefined,updatedAt:p.updatedAt,lon:c[0],lat:c[1]});
 }
 return {sites,skipped};
}

export const DELIVERY_SCOPE={
 cascade:'Cascade: plant compresses to 250 bar and trucks to CNG stations or industrial buyers. Needs PESO cascade and station approvals and a buyer agreement per station; no pipeline approval. A rural station sells about 1.5 t/day of CNG in total, so 15 TPD needs 10–15 stations. Under GOBARdhan (from 1 Sep 2026) transport to a CGD entity is compensated separately; the rate is not published.',
 cgd:'CGD network: injection into the local city-gas steel grid at 16–49 bar (MDPE 3–5 bar). Needs the CGD entity’s written acceptance, injection point, metering and gas-quality terms; volume limited by local demand.',
 trunk:'Trunk pipeline: injection into a GAIL/PIL transmission line (PIL entry 45–98 barg) via a tap-off. Under the GOBARdhan cluster model GAIL builds gathering lines and shared injection works for clusters of 2+ plants (preferably 20 TPD or more); the producer pays its own compressor, GC, SCADA and any length beyond 75 km. Needs operator approval; longest lead time.',
 interim:'Interim cascade then pipeline: cascade until the pipeline connection is commissioned; both approval paths apply.',
};
/** Saved inputs switched to another route: that route's own pipeline distance, costs and lead time, and the
 * compression load for its delivery pressure. User overrides are kept. */
export function routeInputs(saved,{priceMmbtu=null,deliveryMode=null}={}){
 // Switching delivery mode drops Model 9.1 routeCost so economics rebuilds for that mode.
 const patch={...(priceMmbtu?{priceMmbtu}:{}),...(deliveryMode?{deliveryMode,route:deliveryMode,routeCost:null}:{})};
 const I=normaliseInputs({...saved,...patch});
 if(!deliveryMode||deliveryMode===saved.deliveryMode)return I;
 const manual=saved.manualOverrides||{},target=deliveryMode==='cgd'?'cgd':deliveryMode==='trunk'?'trunk':I.pipelineTarget,opt=saved.pipelineOptions?.[target];
 if(opt){
  if(!manual.pipelineKm)I.pipelineKm=opt.km;if(!manual.pipelineRateLakhKm)I.pipelineRateLakhKm=opt.rateLakhKm;if(!manual.injectionSkidLakh)I.injectionSkidLakh=opt.skidLakh;
  if(!manual.pipelineLeadMonths)I.pipelineLeadMonths=opt.leadMonths;if(!manual.pipelineAnnualLakh)I.pipelineAnnualLakh=(I.pipelineKm*I.pipelineRateLakhKm+I.injectionSkidLakh)*.02;
  if(deliveryMode!=='cascade')I.pipelineTarget=target;
 }
 // Interim what-if: keep cascade road inputs and ensure pipeline works are present for the blend.
 if(deliveryMode==='interim'&&!manual.interimDays&&!(I.interimDays>0))I.interimDays=Math.round(I.days*9/12);
 if(!manual.kwhPerKg){
  // Workbook process + compression per route share (interim life-share); not the load-model total.
  if(MARGA_15TPD?.power){
   const P=MARGA_15TPD.power;
   if(deliveryMode==='interim'){
    const f=interimFraction(I);
    I.kwhPerKg=P.processKwhPerKg+f*P.cascadeCompressionKwhPerKg+(1-f)*P.pipelineCompressionKwhPerKg;
   } else if(deliveryMode==='cascade'){
    I.kwhPerKg=P.processKwhPerKg+P.cascadeCompressionKwhPerKg;
   } else {
    I.kwhPerKg=P.processKwhPerKg+P.pipelineCompressionKwhPerKg;
   }
  } else {
   I.kwhPerKg=processLoad(I).modelledKwhKg;
  }
 }
 return I;
}
/** Recalculate saved economics on a shared price and delivery route. Capacity and recipe are not changed here because they need fresh land and supply data. */
export function commonBasis(assessments,{priceMmbtu=null,deliveryMode=null}={}){
 const profileOf=a=>a.inputs?JSON.stringify([a.inputs.tpd,a.inputs.days,Object.entries(a.inputs.mix||{}).filter(([,v])=>v>0).sort(([x],[y])=>x.localeCompare(y))]):null;
 const profiles=new Set(assessments.map(profileOf).filter(Boolean)),sameDesign=profiles.size===1&&assessments.every(a=>a.inputs);
 const rows=assessments.map(a=>{
  if(!a.inputs)return {ok:false,reason:'No saved inputs'};
  const I=routeInputs(a.inputs,{priceMmbtu,deliveryMode});
  const C=economics(I,{computeBreakEven:false});
  return {ok:C.marginKg!=null,routeBasis:a.inputs.pipelineOptions?'route-specific':'saved distance (older model)',pipelineKm:I.deliveryMode==='cascade'?null:I.pipelineKm,roadKm:I.deliveryMode==='cascade'||I.deliveryMode==='interim'?I.roadKm:null,kwhPerKg:I.kwhPerKg,costKg:C.costKg,marginKg:C.marginKg,downsideMargin:C.downsideMargin,cashKg:C.cashOperatingKg,financingKg:C.financingKg,capitalKg:C.capitalKg,deliveryMode:I.deliveryMode,priceMmbtu:I.priceMmbtu};
 });
 return {sameDesign,rows,canRank:sameDesign&&assessments.every(a=>a.current),message:sameDesign?'Same capacity, operating days and recipe; price and delivery route set to a common basis.':'Capacity, operating days or recipe differ. Reopen each site at the same design before ranking; values below are shown for reference only.'};
}
