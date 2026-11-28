import {store} from './lib/store.js';
import {normaliseInputs} from './engine.js';
const drafts=new Map();
const key=pt=>pt.map(v=>(+v).toFixed(6)).join(',');
export function siteScenario(pt,id){
  const saved=id?store.get('userSites',[]).find(s=>s.id===id):null;
  return normaliseInputs(saved?.inputs||drafts.get(key(pt))?.inputs||{});
}
export function setDraft(pt,inputs,snapshot){drafts.set(key(pt),{inputs:normaliseInputs(inputs),snapshot});}
export const getDraft=pt=>drafts.get(key(pt));
export function persistScenario(id,inputs,snapshot){
  const list=store.get('userSites',[]),s=list.find(s=>s.id===id);if(!s)return false;
  s.inputs=normaliseInputs(inputs);s.snapshot=snapshot;s.updatedAt=new Date().toISOString();return store.set('userSites',list);
}
