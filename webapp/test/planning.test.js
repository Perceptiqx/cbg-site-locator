import test from 'node:test';
import assert from 'node:assert/strict';
import {normaliseInputs,supplyPlan,waterPlan,economics,needs,delivery} from '../src/engine.js';
import {evaluateSite} from '../src/assessment.js';
import {estimateSite,ESTIMATION_VERSION} from '../src/estimation.js';
import {activeModelVersion} from '../src/config/scoring-mode.js';
import {buildScenarioRows,scenarioInputs} from '../src/scenario-workbench.js';
import {savedAssessment,comparisonStatus,importSiteRecords} from '../src/saved-assessments.js';
import {csvCell,toCSV} from '../src/lib/csv.js';
const live={land:{byRadius:Object.fromEntries([10,15,20,25,50].map(r=>[r,{40:Math.PI*r*r*.6}]))},gw:{stations:Array.from({length:8},(_,i)=>({lat:17+i*.01,lon:80.4+i*.01,d:i+1,age_days:1,latest:{depth:6,t:'2026-11-28'}})),category:{category:'safe'}}};
const analysis={pt:[80.4,17],score:80,cng:{d:10},mother:{d:15},cgs:{d:18},tapoff:{d:3}};
const base=raw=>estimateSite(raw,live,analysis).inputs;
test('unused potential supply does not become purchased inventory',()=>{
 const P=supplyPlan({tpd:1,supply:{napier:{annualT:1e8}}});
 assert.ok(Math.abs(P.monthly.reduce((s,m)=>s+m.buy,0)-P.feeds[0].purchaseT)<.001);assert.ok(P.peakStockT<.001);assert.equal(P.annualShortfallT,0);
});
test('seasonal stock is sized separately from an annual supply shortfall',()=>{
 const P=supplyPlan({tpd:1,mix:{napier:100},supply:{napier:{annualT:100,months:[1,2,3]}}});
 assert.ok(P.annualShortfallT>7000);assert.ok(P.openingStockT<100);assert.ok(P.peakStockT<100);assert.ok(P.monthly.reduce((s,m)=>s+m.buy,0)<100);
});
test('duplicate harvest months are sanitised and empty months mean no available purchases',()=>{
 const I=normaliseInputs({supply:{napier:{annualT:30000,months:[1,1,2,99]}}});assert.deepEqual(I.supply.napier.months,[1,2]);
 const none=supplyPlan({tpd:1,supply:{napier:{annualT:30000,months:[]}}});assert.equal(none.feeds[0].annualPurchasedT,0);assert.equal(none.coverage,0);
});
test('explicit Napier supply ceiling overrides abundant mapped cropland, including zero',()=>{
 const A=evaluateSite({ scoringModel: '8.5', supply:{napier:{annualT:1000}},manualOverrides:{'supply.napier.annualT':true}},live,analysis);
 assert.ok(A.estimate.procurement.selected.totalAvailableT<=1000/1.5+.01);
 const signA=A.score.parts.feedstock.factors.find(f=>/Sign-up share/i.test(f.label));
 assert.equal(signA.value,0);
 const B=evaluateSite({ scoringModel: '8.5', supply:{napier:{annualT:0}},manualOverrides:{'supply.napier.annualT':true},evidence:{feedstock:true}},live,analysis);
 const signB=B.score.parts.feedstock.factors.find(f=>/Sign-up share/i.test(f.label));
 assert.equal(signB.value,0);assert.ok(B.score.gates.some(g=>g.ok===false));
});
test('confirmed zero water remains zero despite an assumed bore discharge',()=>{
 const I=base({waterSupplyM3Day:0,boreYieldLpm:200,manualOverrides:{waterSupplyM3Day:true},evidence:{water:true}});
 assert.equal(waterPlan(I).available,0);const A=evaluateSite({...I,scoringModel:'8.5'},live,analysis);assert.equal(A.score.parts.water.v,0);assert.equal(A.score.have,5);assert.ok(A.score.gates.some(g=>g.ok===false));
});
test('invalid recipe totals prevent a profitability claim and produce a constraint',()=>{
 const A=evaluateSite({ scoringModel: '8.5', mix:{napier:75}},live,analysis);assert.equal(A.economics.costKg,null);assert.equal(A.economics.marginKg,null);assert.ok(A.score.gates.some(g=>g.ok===false));
});
test('CGD and trunk pipeline cases use different source leads',()=>{
 const a=estimateSite({deliveryMode:'cgd'},live,analysis),b=estimateSite({deliveryMode:'trunk'},live,analysis);
 assert.equal(a.inputs.pipelineKm,20.7);assert.ok(Math.abs(b.inputs.pipelineKm-3.45)<.06);assert.match(a.records.pipelineKm.method,/city gate/);assert.match(b.records.pipelineKm.method,/trunk/);
});
test('lower output scales variable water and procurement financing without shrinking fixed infrastructure',()=>{
 const I=base({deliveryMode:'trunk',utilisationPct:100}),a=economics(I),b=economics({...I,utilisationPct:50});
 assert.equal(a.fundedCapitalCr,b.fundedCapitalCr);assert.ok(Math.abs(a.costs.procurementFinance-b.costs.procurementFinance)<1e-8);
 const annualA=a.costs.water*a.annualKg; // water cost includes fixed water capital.
 const waterCapital=I.waterCapexLakh*1e5*(I.interestPct/100)*(1+I.interestPct/100)**I.years/((1+I.interestPct/100)**I.years-1);
 assert.ok(Math.abs((b.costs.water*b.annualKg-waterCapital)/(annualA-waterCapital)-.5)<1e-6);
 assert.ok(b.costs.labour>a.costs.labour);
});
test('pipeline cash flow removes capital recovery before servicing debt on all owned assets',()=>{
 const I=base({deliveryMode:'trunk',scoringModel:'8.5'}),C=economics({...I,scoringModel:'8.5'});
 const project=(I.plantCapexCr+I.landCapexCr+I.preopCr)+(I.connectionKm*I.lineLakhKm+I.powerFixedLakh+I.waterCapexLakh+I.pipelineKm*I.pipelineRateLakhKm+I.injectionSkidLakh)/100;
 const pipelineAidCr=delivery(I).pipelineAidInr/1e7;
 assert.ok(Math.abs(C.fundedCapitalCr-(project-pipelineAidCr))<1e-8);assert.ok(Math.abs(C.cashOpexAnnual+C.capitalRecoveryAnnual-C.costKg*C.annualKg)<.001);
 assert.ok(C.debtService>0);assert.ok(Math.abs(C.dscr-C.annualCash/C.debtService)<1e-9);
});
test('break-even solves full fixed-design profit rather than capital-only recovery',()=>{
 const I=base({labourLakhYr:200,manualOverrides:{labourLakhYr:true}}),C=economics(I);assert.ok(C.breakEvenUtilPct>1&&C.breakEvenUtilPct<100);
 const low=economics({...I,utilisationPct:C.breakEvenUtilPct-.3},{computeBreakEven:false}),high=economics({...I,utilisationPct:C.breakEvenUtilPct+.3},{computeBreakEven:false});
 assert.ok(low.annualProfit<0);assert.ok(high.annualProfit>=0);
});
test('counterfactual sizing resets size-specific quotes and does not transfer buyer route acceptance',()=>{
 const I=base({plantCapexCr:60,pipelineKm:9,acceptedTpd:15,powerConfirmed:true,manualOverrides:{plantCapexCr:true,pipelineKm:true,leaseRateAcreYr:true},evidence:{offtake:true}});
 const S=scenarioInputs(I,12,'cgd');assert.equal(S.inputs.manualOverrides.plantCapexCr,undefined);assert.equal(S.inputs.manualOverrides.pipelineKm,undefined);assert.equal(S.inputs.manualOverrides.leaseRateAcreYr,true);assert.equal(S.inputs.evidence.offtake,false);assert.equal(S.inputs.acceptedTpd,0);assert.equal(S.inputs.powerConfirmed,false);assert.equal(I.plantCapexCr,60);
});
test('workbench produces all capacity/route cases without network calls or modifying current inputs',async()=>{
 const I=base({}),before=JSON.stringify(I),fetch=globalThis.fetch;globalThis.fetch=()=>{throw new Error('No network allowed');};
 try{const rows=await buildScenarioRows(I,live,analysis,null);assert.equal(rows.length,12);assert.ok(rows.some(r=>r.tpd===12&&r.mode==='cgd'));assert.ok(rows.every(r=>r.costKg!=null));assert.equal(JSON.stringify(I),before);}finally{globalThis.fetch=fetch;}
});
test('workbench cancels obsolete work rather than applying a partial comparison',async()=>{
 let checks=0;const rows=await buildScenarioRows(base({}),live,analysis,null,{current:()=>++checks<2});assert.equal(rows,null);
});
const saved=(extra={})=>({inputs:base({}),snapshot:{score:70,confidence:'Low',decision:'Screening',assessedAt:new Date().toISOString(),gates:[],estimation:{version:activeModelVersion(),coverage:{land:true,groundwater:true},scoreRange:[55,80]},economics:{costKg:60,marginKg:40,dscr:2},...extra}});
test('comparison uses frozen economics from the same saved assessment',()=>{
 const s=saved();s.inputs.priceMmbtu=9000;const a=savedAssessment(s);assert.equal(a.costKg,60);assert.equal(a.marginKg,40);assert.equal(a.observed,2);assert.equal(a.current,true);
});
test('older models, old dates and different capacity recipes cannot be silently ranked together',()=>{
 const a=savedAssessment(saved()),b=savedAssessment(saved({assessedAt:'2020-01-01'}));assert.equal(b.current,false);assert.equal(comparisonStatus([a,b]).canRank,false);
 const old=savedAssessment(saved({estimation:{version:'screening-4.0'}}));assert.match(old.status,/Older model/);
 const other=saved();other.inputs.tpd=20;assert.equal(comparisonStatus([a,savedAssessment(other)]).sameProfile,false);
});
test('saved-site import rejects malformed points, skips duplicates and keeps a valid record',()=>{
 const f=(id,c)=>({type:'Feature',geometry:{type:'Point',coordinates:c},properties:{id,name:'Site'}});
 const result=importSiteRecords({type:'FeatureCollection',features:[f('old',[80,17]),f('bad',[80]),f('ok',[80,17])] },[{id:'old'}]);assert.equal(result.sites.length,1);assert.equal(result.skipped,2);
});
test('spreadsheet exports preserve numbers but prevent imported text from executing as formulas',()=>{
 assert.equal(csvCell(-12),'-12');assert.equal(csvCell('=HYPERLINK("https://bad.test")'),'"\'=HYPERLINK(""https://bad.test"")"');assert.equal(csvCell('@SUM(1)'),"'@SUM(1)");assert.match(toCSV([{name:'=1+1',amount:2}],['name','amount']),/\'=1\+1,2/);
});

test('CSV output quotes actual newlines and defuses whitespace-prefixed formulas',()=>{
 assert.equal(csvCell('  =1+1'),"'  =1+1");assert.equal(csvCell('first\nsecond'),'"first\nsecond"');assert.equal(toCSV([{name:'okay'}],['name']),'name\r\nokay');
});
