import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateSite} from '../src/assessment.js';

const mk=(landFrac,depth,cng,tap,ga)=>{
 const wells=Array.from({length:8},(_,i)=>({name:`W${i}`,d:i+1,lat:17,lon:80,latest:{depth,t:'2026-11-25'},last_year:{depth:depth-.5},age_days:4}));
 const live={
  place:{state:'Andhra Pradesh',district:'NTR'},
  land:{byRadius:Object.fromEntries([10,15,20,25,50].map(r=>[r,{40:Math.PI*r*r*landFrac}]))},
  gw:{stations:wells,category:{category:depth>25?'over-exploited':depth>15?'semi-critical':'safe'}},
  // Model 9.0: keep power resolved so score spread is not collapsed by "Power unknown".
  osm:{substations:[{name:'33/11 test SS',kind:'substation',d:1.2,voltage_kv:33,voltages_kv:[33,11]}],lines:[]},
 };
 return evaluateSite({tpd:15,scoringModel:'8.5'},live,{pt:[80.2369,16.8874],score:80,cng:{d:cng},mother:{d:15},cgs:{d:cng},tapoff:{d:tap},cng50:4,ga:{code:'5.06',residual_tpd:ga}},null,{withSensitivity:false});
};
const parts=A=>Object.fromEntries(Object.entries(A.score.parts).map(([k,p])=>[k,Math.round((p.v??p.value)*100)]));

test('8.5 scores spread across good, mid, weak and poor sites', () => {
  const good=mk(.6,6,10,.7,13.9).score.score,mid=mk(.25,10,30,12,8).score.score,weak=mk(.08,18,60,30,3).score.score,poor=mk(.03,30,120,60,1).score.score;
  assert.ok(good>=55&&good<90,'a good site is not saturated: '+good);
  assert.ok(good-mid>=8,'good and mid are separated: '+good+' vs '+mid);
  assert.ok(mid-weak>=15&&weak>poor);
  assert.ok(mid<=80&&poor<45,'mid/poor '+mid+'/'+poor);
});

test('8.5 neither Location cost nor feedstock is saturated at an ordinary site', () => {
  const P=parts(mk(.25,10,30,12,8));
  assert.ok(P.economics<=100&&P.economics>25,'economics '+P.economics);
  assert.ok(P.feedstock<65&&P.feedstock>30,'feedstock '+P.feedstock);
  const G=mk(.6,6,10,.7,13.9),c=G.estimate.procurement.selected.criteria;
  assert.ok(c.affordability<.8&&c.logistics<.8&&c.land<.95,'no feedstock factor sits near 1 on a good site');
});

test('8.5 an ideal site still outranks a good one', () => {
  const ideal=mk(.8,4,5,.2,20).score.score,good=mk(.6,6,10,.7,13.9).score.score;
  assert.ok(ideal>=good,'ideal is not below good: '+ideal+' vs '+good);
});
