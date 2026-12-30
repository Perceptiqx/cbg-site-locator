import {esc} from './app.js';
import {landGrid,LAND_MODES,LAND_COLORS,dueDiligence} from './land-intelligence.js';
let active=null;
const n=x=>Number.isFinite(x)?x.toLocaleString('en-IN',{maximumFractionDigits:1}):'Unknown';

function diligenceHTML(live={},counts={},radius){
  const items=dueDiligence(live,counts,radius);
  const open=items.filter(i=>i.state==='open').length, partial=items.filter(i=>i.state==='partial').length;
  return `<div class="land-dd" data-land-dd>
    <div class="land-dd-head"><b>Land due diligence</b><span class="muted">${open} open · ${partial} partial · ${items.length - open - partial} ready for screening</span></div>
    <ul class="land-dd-list">${items.map(i=>`<li class="land-dd-item ${esc(i.state)}"><span class="land-dd-tag">${esc(i.state)}</span><div><b>${esc(i.title)}</b><p>${esc(i.detail)}</p><small>${esc(i.next)}</small></div></li>`).join('')}</ul>
  </div>`;
}

export function landExplorerHTML(state={},live={},counts={},radius){
 return '<p>Inspect environmental screening cells inside this radius. These cells are not surveyed fields; aggregate crop-area statistics cannot locate individual farms.</p>'
  +diligenceHTML(live,counts,radius)
  +'<div class="row-btns"><button class="chip '+(state.enabled?'on':'')+'" data-land-explorer>'+(state.enabled?'Hide':'Show')+' land intelligence</button></div><div class="inputs"><label class="inp"><span>Map evidence</span><select data-land-mode>'+Object.entries(LAND_MODES).map(([k,v])=>'<option value="'+k+'" '+(state.mode===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label></div><div class="mini-legend">'+Object.entries(LAND_COLORS).map(([k,c])=>'<span><i style="background:'+c+'"></i>'+k+'</span>').join('')+'</div><p class="hint">Green means favourable evidence for the selected factor, not proven irrigation or fertility. Grey means insufficient local evidence. Crops and field shapes need an approved field API; ownership needs authorised records. Use Measure → Land to digitise a four-corner parcel for acres and dimensions.</p><div data-land-summary></div><div data-land-detail aria-live="polite">Show the layer, then click a coloured cell or imported parcel.</div>';
}
export function landDetailHTML(d){
 const r=d.record||{};
 const actions=[
  d.water?.status==='unknown'?'Collect three nearby monitoring-well readings or drill a test bore before sizing plant water.':null,
  d.ph==null?'Commission a soil lab test (pH, EC, organic carbon) on the target parcel — modelled pH is not a fertility certificate.':null,
  d.ownership==='Unverified'?'Import a survey/pattadar extract (GeoJSON with survey number, owner, source URL and date) or measure the plot with Measure → Land.':null,
  d.cover==null||[10,50,70,80,90,95,100].includes(d.cover)?'Confirm current crop and irrigation source on foot; satellite class is a centre sample only.':null,
 ].filter(Boolean);
 return '<article class="source-card"><h4>'+esc(d.name||d.kind)+'</h4><p>'+esc(d.kind)+' · '+esc(d.status)+'</p><table class="fields"><tr><th>Groundwater context</th><td>'+n(d.water.depth)+' m below ground · '+d.water.n+' usable wells</td></tr><tr><th>Nearest observation</th><td>'+n(d.water.nearestKm)+' km</td></tr><tr><th>Mapped water feature</th><td>'+esc(d.mappedWater?.name||'Not mapped')+' · '+n(d.mappedWater?.km)+' km; irrigation rights unknown</td></tr><tr><th>Soil pH</th><td>'+n(d.ph)+(d.ph==null?' — no local sample':' · modelled soil pH')+'</td></tr><tr><th>Raster class</th><td>'+esc(({10:'Trees',30:'Grass / rangeland',40:'Observed cropland',50:'Built area',60:'Bare ground',70:'Snow / ice',80:'Water',90:'Wetland'})[d.cover]||'Unknown')+' · centre sample only</td></tr><tr><th>Crop</th><td>Not identified; no crop API connected</td></tr><tr><th>Ownership</th><td>'+esc(d.ownership)+'</td></tr>'+[['Owner in imported record',r.owner_name],['Survey number',r.survey_number],['Record date',r.record_date]].filter(([,v])=>v).map(([k,v])=>'<tr><th>'+k+'</th><td>'+esc(v)+'</td></tr>').join('')+'</table><p>'+esc(d.notes)+'</p>'+(actions.length?('<h5>Advisor next steps</h5><ul class="land-next">'+actions.map(a=>'<li>'+esc(a)+'</li>').join('')+'</ul>'):'')+d.water.wells.map(w=>'<p class="hint">'+esc(w.name||w.source)+' · '+n(w.depth)+' m · '+n(w.km)+' km · '+esc(w.date||'undated')+'</p>').join('')+'<p class="hint">Groundwater: government monitoring observations from the site water panel. Land cover: dated source shown in feedstock analysis. Soil: point evidence shown in the water/soil panel. No owner data is sent to a provider.</p></article>';
}
export function handleLandClick(e){
 if(!active?.enabled||!active.map.getLayer('li-fill'))return false;
 const hits=active.map.queryRenderedFeatures(e.point,{layers:['li-fill']});if(!hits.length)return false;
 const d=active.result?.details.get(hits[0].properties.id);if(!d)return false;active.select(d);return true;
}
export function createLandExplorer(map,center,select){
 let fingerprint=null;
 const state={map,enabled:false,result:null,select,disposed:false};
 const install=()=>{
  if(state.disposed||!state.result||!map?.isStyleLoaded?.())return;
  if(state.installedResult===state.result&&state.installedEnabled===state.enabled&&map.getLayer('li-fill')&&map.getLayer('li-outline'))return;
  if(!map.getSource('li-cells'))map.addSource('li-cells',{type:'geojson',data:state.result.geojson});else map.getSource('li-cells').setData(state.result.geojson);
  const before=map.getLayer('ov-focus-pts')?'ov-focus-pts':map.getLayer('ov-focus-ring')?'ov-focus-ring':undefined;
  if(!map.getLayer('li-fill'))map.addLayer({id:'li-fill',type:'fill',source:'li-cells',paint:{'fill-color':['get','color'],'fill-opacity':['case',['==',['get','status'],'unknown'],0,['==',['get','status'],'excluded'],.06,.18]}},before);
  if(!map.getLayer('li-outline'))map.addLayer({id:'li-outline',type:'line',source:'li-cells',paint:{'line-color':['get','color'],'line-width':['case',['boolean',['get','parcel'],false],1.5,0]}},before);
  for(const id of ['li-fill','li-outline'])map.setLayoutProperty(id,'visibility',state.enabled?'visible':'none');
  state.installedResult=state.result;state.installedEnabled=state.enabled;
 };
 map?.on?.('style.load',install);map?.on?.('idle',install);
 return {
  update(live,radius,enabled,mode){
   state.enabled=enabled;
   const key=[live.gw,live.land,live.soil,live.osm,JSON.stringify(live.farms),radius,mode];
   if(enabled&&(!fingerprint||key.some((v,i)=>v!==fingerprint[i]))){state.result=landGrid(center,radius,live,mode);fingerprint=key;}
   active=state;install();return state.result;
  },
  dispose(){state.disposed=true;map?.off?.('style.load',install);map?.off?.('idle',install);if(active===state)active=null;for(const id of ['li-outline','li-fill'])if(map?.getLayer?.(id))map.removeLayer(id);if(map?.getSource?.('li-cells')&&map.removeSource)map.removeSource('li-cells');}
 };
}
