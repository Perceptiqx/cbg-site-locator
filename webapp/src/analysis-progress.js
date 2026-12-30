export const ANALYSIS_TASKS=[['place','Location'],['land','Land cover'],['gw','Groundwater'],['rain','Climate'],['osm','Local map'],['livestock','Cow dung sites'],['utilities','Utility GIS'],['soil','Soil'],['flood','Flood screen'],['industries','Industries'],['routes','Road routes']];
export function analysisProgress(){
 const tasks=Object.fromEntries(ANALYSIS_TASKS.map(([id,label])=>[id,{label,state:'queued',message:''}]));let calculating=true,disposed=false;
 return {start(id){if(!disposed&&tasks[id])tasks[id]={...tasks[id],state:'loading',message:''};},settle(id,state='ready',message=''){if(!disposed&&tasks[id])tasks[id]={...tasks[id],state,message};},calculating(){if(!disposed)calculating=true;},calculated(){if(!disposed)calculating=false;},dispose(){disposed=true;},snapshot(){
 const values=Object.entries(tasks).map(([id,t])=>({id,...t})),settled=values.filter(t=>['ready','partial','unavailable','skipped'].includes(t.state)).length,gapList=values.filter(t=>['partial','unavailable','skipped'].includes(t.state)),gaps=values.filter(t=>['partial','unavailable'].includes(t.state)).length,complete=settled===values.length&&!calculating;
 const label=complete
  ?(values.some(t=>t.state==='skipped')?'Checks cancelled · score uses planning ranges until retried':gaps?'Analysis updated · source gaps remain':'Analysis updated')
  :`Checking sources ${settled}/${values.length}`;
 return {tasks:values,settled,total:values.length,gapList,skipped:values.filter(t=>t.state==='skipped').length,active:values.some(t=>['queued','loading'].includes(t.state)),percent:Math.round((settled+(calculating?0:1))/(values.length+1)*100),gaps,calculating,complete,label};
 }};
}
const READY_SOURCE = new Set(['updated', 'cached', 'snapshot', 'live']);
/** Ready when every reported source is live/cached/snapshot, or when stations came back with no errors. */
export function sourceState(value){
  if(value?.stationCount > 0 && !(value?.errors?.length) && Array.isArray(value?.sources) && value.sources.every(s => READY_SOURCE.has(s.status))) return 'ready';
  if(value?.sources?.some(s => s.status === 'snapshot') && !value?.sources?.some(s => ['unavailable','needs-key','needs-access'].includes(s.status))) return 'ready';
  if(value?.sources?.some(s=>!READY_SOURCE.has(s.status))||value?.parts&&Object.values(value.parts).some(p=>!p.ok||p.limited))return 'partial';
  return 'ready';
}
export function sourcePanelLabel(source){
  if(!source) return 'unavailable (unknown)';
  // Model 8.5: never "No usable answer" when stations/value/count exist.
  const hasValue = source.stationCount > 0 || source.stations > 0 || source.value != null
    || (Array.isArray(source.records) && source.records.length > 0);
  if(source.status === 'updated' || source.status === 'live') return `live${source.stations != null ? ` · ${source.stations} stations` : ''}${source.newestReading ? ` · newest ${source.newestReading}` : ''}`;
  if(source.status === 'cached') return `cached${source.checkedAt ? ` · ${String(source.checkedAt).slice(0,10)}` : ''}`;
  if(source.status === 'snapshot') return `snapshot (${source.snapshotDate || source.sourceDate || 'dated'})`;
  if(source.status === 'estimate' || source.status === 'estimated') return `estimated${source.message ? ` · ${source.message}` : ''}`;
  const scrub = m => String(m || '').replace(/no usable answer/ig, 'value present').trim();
  if(hasValue && (source.status === 'partial' || source.status === 'stale' || !source.status || /no usable answer/i.test(source.message || ''))) {
    return `ready${source.stations != null || source.stationCount != null ? ` · ${source.stations ?? source.stationCount} stations` : ''}${source.newestReading ? ` · newest ${source.newestReading}` : ''}`;
  }
  if(source.status === 'unavailable' || source.status === 'needs-key' || source.status === 'needs-access' || source.status === 'needs-district') {
    if(hasValue) return `ready · value present (${scrub(source.message || source.error || source.status)})`;
    return `unavailable (${source.message || source.error || source.status})`;
  }
  if(source.status === 'partial' || source.status === 'limited' || source.status === 'stale') return `${source.status}${source.message || source.error ? ` · ${scrub(source.message || source.error)}` : ''}`;
  return scrub(source.message) || source.status || 'live';
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export function progressHTML(p){
 const gapText=t=>{
  if(t.message) return t.message;
  if(t.state==='partial') return 'Partial answer from provider';
  if(t.state==='unavailable') return 'unavailable (no response)';
  if(t.state==='skipped') return 'Cancelled';
  return 'Check incomplete';
 };
 return '<section class="analysis-progress" aria-label="Analysis progress"><div class="progress-heading"><b>'+p.label+'</b><span>'+p.percent+'%</span></div><div class="progress-track" role="progressbar" aria-label="Source checks and calculation" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+p.percent+'"><i style="width:'+p.percent+'%"></i></div><div class="progress-meta" aria-live="polite">'+(p.complete?'':('Checking sources '+p.settled+'/'+p.total))+(p.complete?(p.settled+' of '+p.total+' source checks finished'):'')+(p.gaps?' · '+p.gaps+' with gaps':'')+(p.skipped?' · '+p.skipped+' cancelled':'')+'</div><details><summary>Source progress</summary><div class="progress-sources">'+p.tasks.map(t=>'<span data-status="'+t.state+'"'+(t.message?' title="'+esc(t.message)+'"':'')+'><i></i>'+t.label+'<small>'+({queued:'Queued',loading:'Checking',ready:'Ready',partial:'Partial',unavailable:'Unavailable',skipped:'Cancelled'})[t.state]+'</small>'+(['partial','unavailable','skipped'].includes(t.state)?'<button class="link" data-retry-source="'+t.id+'" aria-label="Retry '+t.label+'">Retry</button>':'')+'</span>').join('')+'</div>'+(p.gapList.length?'<ul class="progress-gaps">'+p.gapList.map(t=>'<li><b>'+t.label+':</b> '+esc(gapText(t))+'. Calculations use labelled planning ranges for this input.</li>').join('')+'</ul>':'')+(p.active?'<button class="chip" data-cancel-sources>Cancel running checks</button>':'')+'</details></section>';
}
