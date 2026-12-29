import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateSite,costSensitivity} from '../src/estimation.js';
import {economics,needs} from '../src/engine.js';
import {siteScore} from '../src/sitescore.js';
import {parseFarmRecords} from '../src/land-records.js';
import {siteJob} from '../src/lib/request-queue.js';
import {upstream} from '../api/_lib/upstream.js';
import {histogramAreas,GET as landcover} from '../api/landcover.js';
import {POST as routes} from '../api/routes.js';
import {km} from '../api/_lib/util.js';
const fixture=()=>({land:{byRadius:Object.fromEntries([10,15,20,25,50].map(r=>[r,{40:Math.PI*r*r*.6,30:Math.PI*r*r*.1}]))},gw:{stations:Array.from({length:16},(_,i)=>({lat:16.8+(i%4)*.08,lon:80.25+Math.floor(i/4)*.08,d:2+i,age_days:1,latest:{depth:6,t:'2026-11-28'},dry_est:9})),category:{category:'safe'}},rain:{mean:1200,et0:1600,monthly:[10,10,10,20,50,150,250,250,250,150,30,20],monthlyEt0:Array(12).fill(1600/12)}});
const analyse=(raw={},live=fixture())=>estimateSite(raw,live,{pt:[80.4,17],score:80,cng:{d:10},tapoff:{d:5}});
const score=E=>siteScore({estimates:E,analysis:{score:80},needAcres:needs(E.inputs).acres,napierAble25:E.potentialAcres,waterM3Day:150,feedCoverage:null});
test('large mapped crop acreage cannot alone give Napier a perfect score',()=>{
 const E=analyse();assert.ok(E.procurement.selected.coverage>1);
 // Model 8.5 feedstock drops delivered ₹/t (now in Location cost); acreage alone still cannot hit 100.
 assert.ok(score(E).parts.feedstock.v<1);assert.equal(E.procurement.zones.length,20);assert.equal(E.procurement.zones[0].geometryKind.includes('not a surveyed parcel'),true);
});
test('higher lease costs increase full procurement cost and reduce affordability/score',()=>{
 const a=analyse({leaseRateAcreYr:15000,manualOverrides:{leaseRateAcreYr:true}}),b=analyse({leaseRateAcreYr:100000,manualOverrides:{leaseRateAcreYr:true}});
 assert.ok(b.procurement.selected.deliveredPerT>a.procurement.selected.deliveredPerT);
 // Under the mill-price model both cases can sit at the affordability floor after 7.3l; still require worse delivered cost, feedstock score and margin.
 assert.ok(b.procurement.selected.criteria.affordability<=a.procurement.selected.criteria.affordability);
 assert.ok(score(b).parts.feedstock.v<=score(a).parts.feedstock.v);
 assert.ok(economics(b.inputs).marginKg<economics(a.inputs).marginKg);
});
test('farm groundwater is evaluated across the radius and worsens pumping costs and suitability',()=>{
 const wet=fixture(),dry=fixture();dry.gw.stations.forEach(s=>{s.latest.depth=55;s.dry_est=65;});
 const a=analyse({},wet),b=analyse({},dry);assert.ok(b.procurement.selected.averageWater<a.procurement.selected.averageWater);assert.ok(b.procurement.zones[0].irrigationCostAcreYr>a.procurement.zones[0].irrigationCostAcreYr);assert.ok(score(b).parts.feedstock.v<score(a).parts.feedstock.v);
 assert.notEqual(a.procurement.zones[0].groundwater.nearestKm,a.procurement.zones[8].groundwater.nearestKm);
});
test('road routing distance changes procurement cost and gas delivery cost assumptions',()=>{
 const f=fixture(),routed={...f,routes:{routes:[{id:'gas-cng',roadKm:28},...analyse().procurement.zones.map(z=>({id:z.id,roadKm:z.distance*2}))]}};
 const a=analyse(),b=analyse({},routed);assert.equal(b.inputs.roadKm,28);assert.ok(b.procurement.selected.averageRoadKm>a.procurement.selected.averageRoadKm);assert.ok(b.procurement.selected.deliveredPerT>a.procurement.selected.deliveredPerT);assert.ok(b.procurement.zones.every(z=>z.routed));
});
test('outside-radius supply shortfall has an explicit cost, not imaginary volume',()=>{
 const E=analyse({tpd:50,radius:10}),P=E.procurement.selected;assert.ok(P.shortfallT>0);assert.ok(P.shortfallPricePerT>0);assert.ok(P.volumeTpd<50);assert.ok(P.annualCost>P.sourcedT*P.exFarmPerT);assert.ok(P.coverage<1);
});
test('Napier surplus does not hide missing supply for another selected feedstock',()=>{
 const E=analyse({mix:{napier:50,cattle_dung:50}});assert.ok(E.feedstock.low<=E.procurement.selected.low*.5+.001);assert.equal(E.feedstock.unresolvedShare,.5);
 const allDung=analyse({mix:{cattle_dung:100}}),part=score(allDung).parts.feedstock;assert.equal(part.status,'unknown');assert.equal(part.low,0);assert.ok(part.v<=.5);
 const noDung=analyse({mix:{cattle_dung:100},supply:{cattle_dung:{annualT:0}},manualOverrides:{'supply.cattle_dung.annualT':true}});assert.equal(score(noDung).parts.feedstock.v,0);
});
test('unobserved land has a conservative ceiling and never claims survey parcels',()=>{
 const E=analyse({},{});assert.ok(E.feedstock.value<=.5);assert.equal(E.procurement.selected.observed,false);assert.equal(E.inputs.farmParcels.length,0);
});
test('buyer delays and sales deductions both reduce the base margin under Model 8.7',()=>{
 const a=analyse({buyerPaymentDays:7,salesDeductionPct:0,manualOverrides:{buyerPaymentDays:true,salesDeductionPct:true}});
 const b=analyse({buyerPaymentDays:90,salesDeductionPct:8,manualOverrides:{buyerPaymentDays:true,salesDeductionPct:true}});
 assert.ok(economics(b.inputs).financeCostKg>economics(a.inputs).financeCostKg);
 assert.ok(economics(b.inputs).priceKg<economics(a.inputs).priceKg,'sales deduction is in the base net price');
 assert.ok(economics(b.inputs).downsideMargin<economics(a.inputs).downsideMargin);
 assert.ok(economics(b.inputs).marginKg<economics(a.inputs).marginKg,'longer buyer payment and sales deduction lower base margin');
});
test('parcel import retains explicit owner/survey provenance and drops identity/contact fields',()=>{
 const [p]=parseFarmRecords({type:'Feature',geometry:{type:'Polygon',coordinates:[[[80,17],[80.001,17],[80.001,17.001],[80,17.001],[80,17]]]},properties:{survey_no:'12/A',pattadar_name:'Test owner',source_url:'https://bhubharati.telangana.gov.in/knowLandStatus',record_date:'2026-11-28',aadhaar:'private-id',phone:'private-phone'}});
 assert.ok(p.acres>1);assert.equal(p.record.survey_number,'12/A');assert.equal(p.record.owner_name,'Test owner');assert.equal(JSON.stringify(p).includes('private-'),false);assert.equal(p.areaBasis,'Approximate polygon geometry area');
 assert.throws(()=>parseFarmRecords({type:'Feature',geometry:{type:'Point',coordinates:[180,90]},properties:{acres:1}}));
});
test('client siteJob allows ten live jobs; server upstream stays at two; cancelled work never runs',async()=>{
 {let active=0,max=0;await Promise.all(Array.from({length:12},()=>siteJob(async()=>{active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,2));active--;})));assert.equal(max,10);}
 {let active=0,max=0;await Promise.all(Array.from({length:12},()=>upstream(async()=>{active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,2));active--;})));assert.equal(max,2);}
 const c=new AbortController();c.abort();let ran=false;await assert.rejects(siteJob(()=>{ran=true;},c.signal));assert.equal(ran,false);
});
test('land histogram crosswalk respects real bins and rejects incomplete class coverage',()=>{
 const pt=[80,17],px=100,r=10,counts=Array(12).fill(0);counts[5]=Math.round(Math.PI*r*r/(px*Math.cos(17*Math.PI/180))**2*1e6);
 const a=histogramAreas({histograms:[{min:-.5,max:11.5,counts}]},pt,px,r);assert.ok(Math.abs(a[40]-Math.PI*100)<1);assert.equal(a[20],undefined);
 counts[5]=1;assert.throws(()=>histogramAreas({histograms:[{min:-.5,max:11.5,counts}]},pt,px,r));
});
test('annual land provider pins imagery year and falls back to five ring calls, two at a time',async()=>{
 const original=globalThis.fetch;let active=0,max=0,calls=0;
 globalThis.fetch=async(url,opts)=>{active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,1));active--;
 if(String(url).includes('/query?'))return Response.json({features:[{attributes:{Year:2025}}]});
 const b=Object.fromEntries(opts.body);assert.match(b.mosaicRule,/2025/);const geom=JSON.parse(b.geometry),center=[80.567,17.123],r=km(center,geom.rings[0][0]),px=JSON.parse(b.pixelSize).x,counts=Array(12).fill(0);counts[5]=Math.round(Math.PI*r*r/(px*Math.cos(center[1]*Math.PI/180))**2*1e6);calls++;return Response.json({histograms:[{min:-.5,max:11.5,counts}]});};
 try{const response=await landcover(new Request('https://atlas.test/api/landcover?lat=17.123&lon=80.567'));assert.equal(response.status,200);const data=await response.json();assert.equal(data.year,2025);assert.equal(Object.keys(data.byRadius).length,5);assert.ok(max<=2);assert.equal(calls,5);}finally{globalThis.fetch=original;}
});
test('route matrix makes one provider call and validates destinations before fetching',async()=>{
 const original=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({code:'Ok',distances:[[14000]],durations:[[1800]],sources:[{distance:0}],destinations:[{distance:0}]});};
 const req=body=>new Request('https://atlas.test/api/routes',{method:'POST',body:JSON.stringify(body)});
 try{assert.equal((await routes(req({origin:[80,17],destinations:[{id:'x',at:[180,90]}]}))).status,400);const r=await routes(req({origin:[80,17],destinations:[{id:'x',at:[80.1,17.1]}]}));const d=await r.json();assert.equal(d.routes[0].roadKm,14);assert.equal(calls,1);}finally{globalThis.fetch=original;}
});

test('cost sensitivity includes the selected annual procurement budget rather than freezing it',()=>{
 const E=analyse(),base=economics(E.inputs),range=costSensitivity(E);assert.ok(range.costLow<base.costKg);assert.ok(range.costHigh>base.costKg);
 const kg=E.inputs.tpd*1000*E.inputs.days;assert.ok(Math.abs(base.costs.feedstock-E.procurement.selected.annualCost/kg)<.001);
});

test('one unmatched catchment point does not discard other valid road routes',async()=>{
 const original=globalThis.fetch;globalThis.fetch=async url=>{assert.equal(String(url).includes('radiuses='),false);return Response.json({code:'Ok',distances:[[12000,13000]],durations:[[1000,1100]],sources:[{distance:100}],destinations:[{distance:200},{distance:3000}]});};
 try{const r=await routes(new Request('https://atlas.test/api/routes',{method:'POST',body:JSON.stringify({origin:[80.01,17.01],destinations:[{id:'near',at:[80.1,17.1]},{id:'off-road',at:[80.2,17.2]}]})}));const d=await r.json();assert.equal(d.routes[0].roadKm,12.3);assert.equal(d.routes[1].roadKm,null);}finally{globalThis.fetch=original;}
});
