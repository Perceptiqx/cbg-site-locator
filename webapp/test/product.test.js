import test from 'node:test';
import assert from 'node:assert/strict';
import {MAP_GROUPS,initialVisibility,groupState,groupCount} from '../src/product-state.js';
import {jumpToAnalysis,captureReadingPosition,restoreReadingPosition} from '../src/panel-navigation.js';
test('first product launch starts clean without deleting saved-site visibility or records',()=>{
 const layers=[{id:'sites'},{id:'pipelines'},{id:'cng'}],saved={pipelines:true,cng:true};
 assert.deepEqual(initialVisibility(layers,saved,false),{sites:true,pipelines:false,cng:false});assert.equal(saved.pipelines,true);
 assert.deepEqual(initialVisibility(layers,{cng:true},true),{sites:true,pipelines:false,cng:true});
});
test('group toggles reflect partial selection and count underlying records honestly',()=>{
 const g=MAP_GROUPS.find(g=>g.id==='buyers');assert.equal(groupState(g,{}),'off');assert.equal(groupState(g,{cng:true}),'mixed');assert.equal(groupState(g,Object.fromEntries(g.layers.map(l=>[l,true]))),'on');
 assert.equal(groupCount(g,{cng:{features:[{},{}]},cgs:{features:[{}]}}),3);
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
