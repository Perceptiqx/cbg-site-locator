import {store} from './lib/store.js';
import {normaliseInputs} from './engine.js';
const drafts=new Map();
const key=pt=>pt.map(v=>(+v).toFixed(6)).join(',');
export function siteScenario(pt,id){
  const saved=id?store.get('userSites',[]).find(s=>s.id===id):null;
  return normaliseInputs(saved?.inputs||drafts.get(key(pt))?.inputs||{});
}
export function savedLiveSnapshots(id,pt){
  const saved=id?store.get('userSites',[]).find(s=>s.id===id):null;
  return saved?.liveSnapshots||drafts.get(key(pt))?.liveSnapshots||null;
}
export function setDraft(pt,inputs,snapshot,liveSnapshots){
  const prev=drafts.get(key(pt));
  drafts.set(key(pt),{inputs:normaliseInputs(inputs),snapshot,liveSnapshots:liveSnapshots||prev?.liveSnapshots||null});
}
export const getDraft=pt=>drafts.get(key(pt));
export function persistScenario(id,inputs,snapshot,liveSnapshots){
  const list=store.get('userSites',[]),s=list.find(s=>s.id===id);if(!s)return false;
  s.inputs=normaliseInputs(inputs);s.snapshot=snapshot;
  if(liveSnapshots&&Object.keys(liveSnapshots).length)s.liveSnapshots={...(s.liveSnapshots||{}),...liveSnapshots};
  s.updatedAt=new Date().toISOString();return store.set('userSites',list);
}
