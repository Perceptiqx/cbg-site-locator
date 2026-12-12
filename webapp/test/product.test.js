import test from 'node:test';
import assert from 'node:assert/strict';
import {MAP_GROUPS,MAP_PRESETS,FOCUS_MASTERS,initialVisibility,groupState,groupCount,focusViewFromPrefs,setFocusPrefs,UI92_DEFAULT_ON,PRODUCT_LAYOUT_VERSION} from '../src/product-state.js';
import {jumpToAnalysis,captureReadingPosition,restoreReadingPosition} from '../src/panel-navigation.js';
test('UI 9.2 quiet-map defaults pin, tap-offs, CNG, plants and substations',()=>{
 const layers=[{id:'sites'},{id:'pipelines'},{id:'cng'},{id:'ipsv'},{id:'plants'},{id:'substations'},{id:'kvks'}];
 assert.equal(PRODUCT_LAYOUT_VERSION,2);
 assert.deepEqual(initialVisibility(layers,{},false),{
   sites:true,pipelines:false,cng:true,ipsv:true,plants:true,substations:true,kvks:false,
 });
 assert.ok(UI92_DEFAULT_ON.has('substations'));
 assert.deepEqual(initialVisibility(layers,{cng:false,pipelines:true},true),{
   sites:true,pipelines:true,cng:false,ipsv:true,plants:true,substations:true,kvks:false,
 });
});
test('group toggles reflect partial selection and count underlying records honestly',()=>{
 const g=MAP_GROUPS.find(g=>g.id==='cgd');assert.equal(groupState(g,{}),'off');assert.equal(groupState(g,{cng:true}),'mixed');assert.equal(groupState(g,Object.fromEntries(g.layers.map(l=>[l,true]))),'on');
 assert.equal(groupCount(g,{cng:{features:[{},{}]},cgs:{features:[{}]}}),3);
});
test('thematic masters and presets cover quiet, gas, feedstock and clean hunts',()=>{
 assert.deepEqual(MAP_GROUPS.map(g=>g.id),['gasgrid','cgd','plants','power','kvk','industry','sites']);
 assert.ok(FOCUS_MASTERS.some(m=>m.id==='land'));
 assert.ok(MAP_PRESETS.find(p=>p.id==='quiet')?.layers.power);
 assert.ok(MAP_PRESETS.find(p=>p.id==='injection')?.layers.gasgrid);
 assert.equal(MAP_PRESETS.find(p=>p.id==='injection')?.layers.kvk,true);
 assert.equal(MAP_PRESETS.find(p=>p.id==='clean')?.layers.industry,false);
 assert.equal(MAP_PRESETS.find(p=>p.id==='clean')?.layers.kvk,false);
 assert.equal(MAP_PRESETS.find(p=>p.id==='injection')?.layers.sites,true,'injection keeps saved sites visible');
});
test('focus prefs drive analysis overlays without inventing scores',()=>{
 const prefs=setFocusPrefs({land:true,water:false,power:true,livestock:false,focusIndustry:true});
 const v=focusViewFromPrefs(prefs);
 assert.equal(v.land,true);
 assert.ok(v.groups.includes('power'));
 assert.ok(v.groups.includes('industry'));
 assert.ok(!v.groups.includes('water'));
 assert.ok(!v.groups.includes('livestock'));
});
test('section navigation opens the target and scrolls only the panel viewport',()=>{
 let called;const target={open:false,getBoundingClientRect:()=>({top:550})};
 const root={scrollTop:100,getBoundingClientRect:()=>({top:200}),querySelector:s=>s==='details[data-sec="farms"]'?target:null,scrollTo:o=>called=o};
 assert.equal(jumpToAnalysis('farms',root),true);assert.equal(target.open,true);assert.equal(called.top,438);
 assert.equal(jumpToAnalysis('overview',root),true);assert.equal(called.top,0);assert.equal(jumpToAnalysis('missing',root),false);assert.equal(jumpToAnalysis('bad"selector',root),false);
});
test('live updates restore section offset and open references despite layout changes',()=>{
 const root={scrollTop:600,getBoundingClientRect:()=>({top:100})};let top=84;
 const source={dataset:{},open:true,closest:()=>({dataset:{sec:'farms'}}),querySelector:()=>({textContent:'Source 12 records'})};
 const anchor={dataset:{sec:'farms'},open:true,getBoundingClientRect:()=>({top})};
 const el={closest:()=>root,querySelectorAll:s=>s==='details[data-sec]'?[anchor]:[anchor,source],querySelector:()=>anchor};
 const state=captureReadingPosition(el);source.open=false;anchor.open=false;top=134;root.scrollTop=580;
 restoreReadingPosition(el,state);assert.equal(source.open,true);assert.equal(anchor.open,true);assert.equal(root.scrollTop,630);
});
