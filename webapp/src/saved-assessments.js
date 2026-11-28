import {ESTIMATION_VERSION} from './estimation.js';
import {normaliseInputs} from './engine.js';
const finite=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
export function scenarioProfile(raw){
 const I=normaliseInputs(raw);
 return JSON.stringify([I.tpd,I.days,I.utilisationPct,I.deliveryMode,I.pipelineTarget,I.priceMmbtu,I.energyMmbtuKg,Object.entries(I.mix).filter(([,v])=>v>0).sort(([a],[b])=>a.localeCompare(b))]);
}
export function savedAssessment(site,now=Date.now()){
 const snap=site.snapshot||{},I=site.inputs||snap.inputs,date=Date.parse(snap.assessedAt),version=snap.estimation?.version||'Legacy / unknown';
 const validDate=Number.isFinite(date)&&date<=now+3600000,ageHours=validDate?Math.max(0,(now-date)/3600000):null;
 const modelCurrent=version===ESTIMATION_VERSION,fresh=ageHours!=null&&ageHours<=24;
 const failed=Array.isArray(snap.gates)?snap.gates.filter(g=>g.ok===false).map(g=>g.text):[];
 const C=snap.economics||{};if(finite(C.marginKg)!=null&&C.marginKg<0)failed.push('Negative base margin');
 const status=!validDate?'No dated assessment':!modelCurrent?'Older model — reassess':!fresh?'Over 24 hours — refresh':failed.length?'Constraint in saved assessment':'Current screening snapshot';
 const coverage=snap.estimation?.coverage||{},observed=['land','groundwater','power','weather'].filter(k=>coverage[k]===true).length;
 return {score:finite(snap.score),scoreRange:Array.isArray(snap.estimation?.scoreRange)?snap.estimation.scoreRange:null,costKg:finite(C.costKg),marginKg:finite(C.marginKg),downsideMargin:finite(C.downsideMargin),dscr:finite(C.dscr),upfrontCr:finite(C.upfrontCr),feedCoverage:finite(I?.procurementSummary?.coverage),
  confidence:snap.confidence||'Unknown',decision:snap.decision||'Reassess site',assessedAt:snap.assessedAt||'',model:version,ageHours,status,observed,failed,current:modelCurrent&&fresh,rankable:modelCurrent&&fresh&&!failed.length&&finite(snap.score)!=null,profile:I?scenarioProfile(I):null,inputs:I};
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
  sites.push({id,name:typeof p.name==='string'?p.name.slice(0,240):'Imported site',notes:typeof p.notes==='string'?p.notes.slice(0,6000):'',inputs:p.inputs&&typeof p.inputs==='object'?normaliseInputs(p.inputs):undefined,snapshot:p.snapshot&&typeof p.snapshot==='object'?p.snapshot:undefined,updatedAt:p.updatedAt,lon:c[0],lat:c[1]});
 }
 return {sites,skipped};
}
