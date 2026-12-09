import test from 'node:test';
import assert from 'node:assert/strict';
import {analysisProgress,ANALYSIS_TASKS,sourceState} from '../src/analysis-progress.js';
import {powerCandidates,assessPower} from '../src/power-model.js';
import {viewFor,applyAnalysisView} from '../src/analysis-views.js';
import {estimateSite} from '../src/estimation.js';
import {siteScore} from '../src/sitescore.js';
const budget={connectionKm:5,lineLakhKm:10,powerFixedLakh:50,plantCapexCr:45,powerConfirmed:false};
test('progress represents completed checks, and source failures never imply complete evidence',()=>{
 const p=analysisProgress();assert.equal(p.snapshot().percent,0);p.calculated();const step=Math.round(100/(ANALYSIS_TASKS.length+1));assert.equal(p.snapshot().percent,step);
 for(const [id]of ANALYSIS_TASKS){p.start(id);p.settle(id,id==='soil'?'unavailable':'ready');}
 const s=p.snapshot();assert.equal(s.percent,100);assert.equal(s.gaps,1);assert.match(s.label,/gaps remain/);
 p.calculating();assert.equal(p.snapshot().complete,false);assert.equal(p.snapshot().percent,Math.round(100*ANALYSIS_TASKS.length/(ANALYSIS_TASKS.length+1)));
});
test('disposed selections cannot advance progress from late source responses',()=>{
 const p=analysisProgress();p.start('land');p.dispose();p.settle('land');p.calculated();assert.equal(p.snapshot().settled,0);assert.equal(p.snapshot().calculating,true);
});
test('partial provider results and missing credentials are distinct from a ready check',()=>{
 assert.equal(sourceState({parts:{power:{ok:true},industry:{ok:false}}}),'partial');
 assert.equal(sourceState({sources:[{status:'needs-key'}]}),'partial');assert.equal(sourceState({sources:[{status:'updated'}]}),'ready');
 assert.equal(sourceState({sources:[{status:'snapshot',snapshotDate:'2026-12-08'}]}),'ready');
 assert.equal(sourceState({stationCount:15,errors:[],sources:[{status:'updated'},{status:'updated'}]}),'ready');
});
test('a known AP utility is not silently used as a Telangana connection candidate',()=>{
 const c=powerCandidates({place:{state:'Telangana'},osm:{substations:[{name:'AP substation',kind:'substation',state:'Andhra Pradesh',d:.1,voltages_kv:[33,11]}],lines:[{name:'TG feeder',operator:'TGNPDCL',d:2,voltage_kv:11}]}});
 assert.equal(c.crossBorder.length,1);assert.equal(c.eligible.length,1);assert.equal(c.eligible[0].name,'TG feeder');
});
test('unknown voltage is never guessed from a nearby factory or high-voltage tower',()=>{
 const c=powerCandidates({osm:{lines:[{d:.01,voltage_kv:null},{d:.02,voltage_kv:400}],industries:[{name:'Steel works',d:.01}]}});
 assert.equal(c.eligible.length,0);const p=assessPower(budget,{candidates:c,industry:{name:'Steel works',d:.01}});
 assert.equal(p.status,'unknown');assert.equal(p.value,.5);assert.deepEqual([p.low,p.high],[.05,.95]);assert.equal(p.factors.length,0);
});
test('secondary connection voltage is retained instead of scoring a 132 kV terminal as 33 kV',()=>{
 const c=powerCandidates({osm:{substations:[{name:'132/33 kV',kind:'substation',d:1,voltage_kv:132,voltages_kv:[132,33]}]}});
 assert.equal(c.eligible[0].connectionVoltageKv,33);
 const dual=powerCandidates({osm:{substations:[{name:'33/11 kV',kind:'substation',d:1,voltages_kv:[33,11]}]}});
 assert.deepEqual(dual.eligible[0].offeredKv,[11,33]);
});
test('route and connection capital affect mapped power; confirmation is not an automatic 100',()=>{
 const option={name:'11 kV line',straightKm:.2,kv:11,assetType:'line',evidence:{value:.7,label:'OpenStreetMap, voltage tagged',ageYears:null}},near=assessPower({...budget,connectionKm:.3},{option}),far=assessPower({...budget,connectionKm:18},{option});
 assert.ok(near.value>far.value);assert.ok(near.value<=.8);
 const confirmed=assessPower({...budget,connectionKm:18,powerConfirmed:true},{option});assert.ok(confirmed.value<1);assert.equal(confirmed.status,'confirmed');
});
test('an industry alone does not change an invented power-extension distance',()=>{
 const a=estimateSite({},{}),b=estimateSite({},{osm:{industries:[{name:'Factory',d:.1}],lines:[],substations:[]}});
 assert.equal(a.inputs.connectionKm,5);assert.equal(b.inputs.connectionKm,5);assert.equal(a.power.value,b.power.value);assert.equal(a.power.status,'unknown');
});
test('a confirmed zero buyer acceptance scores zero, independently of GA residual',()=>{
 const E=estimateSite({},{});const a=siteScore({estimates:E,analysis:{score:100,ga:{residual:999}},offtakeCoverage:0,evidence:{offtake:true}});
 assert.equal(a.parts.offtake.v,0);assert.equal(a.parts.offtake.high,0);const b=siteScore({estimates:E,analysis:{score:100,ga:{residual:0}},offtakeCoverage:0,evidence:{offtake:true}});assert.equal(a.score,b.score);
});
test('analysis links reveal the appropriate view while preserving all hidden detail nodes',()=>{
 assert.equal(viewFor('power'),'utilities');assert.equal(viewFor('sources'),'supply');assert.equal(viewFor('score'),'evidence');assert.equal(viewFor('workbench'),'economics');
 const nodes=['summary','utilities','evidence'].map(v=>({dataset:{analysisView:v},setAttribute(){}}));const el={querySelectorAll:()=>nodes,closest:()=>null};
 applyAnalysisView(el,'evidence');assert.equal(nodes[0].hidden,true);assert.equal(nodes[2].hidden,false);assert.equal(nodes.length,3);
});
