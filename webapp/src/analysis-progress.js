export const ANALYSIS_TASKS=[['place','Location'],['land','Land cover'],['gw','Groundwater'],['rain','Climate'],['osm','Local map'],['utilities','Utility GIS'],['soil','Soil'],['industries','Industries'],['routes','Road routes']];
export function analysisProgress(){
 const tasks=Object.fromEntries(ANALYSIS_TASKS.map(([id,label])=>[id,{label,state:'queued',message:''}]));let calculating=true,disposed=false;
 return {start(id){if(!disposed&&tasks[id])tasks[id].state='loading';},settle(id,state='ready',message=''){if(!disposed&&tasks[id])tasks[id]={...tasks[id],state,message};},calculating(){if(!disposed)calculating=true;},calculated(){if(!disposed)calculating=false;},dispose(){disposed=true;},snapshot(){
 const values=Object.entries(tasks).map(([id,t])=>({id,...t})),settled=values.filter(t=>['ready','partial','unavailable','skipped'].includes(t.state)).length,gaps=values.filter(t=>['partial','unavailable'].includes(t.state)).length,complete=settled===values.length&&!calculating;
 return {tasks:values,settled,total:values.length,percent:Math.round((settled+(calculating?0:1))/(values.length+1)*100),gaps,calculating,complete,label:complete?(gaps?'Analysis updated · source gaps remain':'Analysis updated'):calculating?'Calculating site estimates':'Checking sources · score is provisional'};
 }};
}
export function sourceState(value){if(value?.sources?.some(s=>!['updated','cached'].includes(s.status))||value?.parts&&Object.values(value.parts).some(p=>!p.ok||p.limited))return 'partial';return 'ready';}
export function progressHTML(p){
 return '<section class="analysis-progress" aria-label="Analysis progress"><div class="progress-heading"><b>'+p.label+'</b><span>'+p.percent+'%</span></div><div class="progress-track" role="progressbar" aria-label="Source checks and calculation" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+p.percent+'"><i style="width:'+p.percent+'%"></i></div><div class="progress-meta" aria-live="polite">'+p.settled+' of '+p.total+' source checks finished'+(p.gaps?' · '+p.gaps+' with gaps':'')+'</div><details><summary>Source progress</summary><div class="progress-sources">'+p.tasks.map(t=>'<span data-status="'+t.state+'"><i></i>'+t.label+'<small>'+({queued:'Queued',loading:'Checking',ready:'Ready',partial:'Partial',unavailable:'Unavailable',skipped:'Skipped'})[t.state]+'</small></span>').join('')+'</div></details></section>';
}
