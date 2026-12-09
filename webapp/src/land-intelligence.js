import {km} from './lib/geo.js';
export const LAND_MODES={water:'Groundwater context',soil:'Soil pH',cover:'Observed land cover',suitability:'Napier screening',ownership:'Ownership coverage'};
export const LAND_COLORS={favourable:'#15966d',caution:'#e2a321',constraint:'#d45d52',unknown:'#93a2ac',excluded:'#64748b'};
function waterDistance(at,osm){
 const kx=111.32*Math.cos(at[1]*Math.PI/180),ky=110.57;let best=null;
 for(const w of osm?.water||[])for(let i=1;i<(w.geometry?.length||0);i++){const a=w.geometry[i-1],b=w.geometry[i];const ax=(a[0]-at[0])*kx,ay=(a[1]-at[1])*ky,dx=(b[0]-a[0])*kx,dy=(b[1]-a[1])*ky,t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1))),d=Math.hypot(ax+t*dx,ay+t*dy);if(!best||d<best.km)best={km:d,name:w.name||'Mapped water feature'};}
 return best;
}
const finite=x=>typeof x==='number'&&Number.isFinite(x);
export function waterAt(at,gw){
 const wells=(gw?.stations||[]).filter(w=>!w.qc&&finite(w.lon)&&finite(w.lat)&&finite(w.latest?.depth)&&w.latest.depth>=0&&(w.age_days??999)<=240)
 .map(w=>({...w,d:km(at,[w.lon,w.lat])})).filter(w=>w.d<=20).sort((a,b)=>a.d-b.d).slice(0,8);
 if(wells.length<3)return {status:'unknown',depth:null,n:wells.length,nearestKm:wells[0]?.d??null,wells:[]};
 const weight=w=>1/(Math.max(.5,w.d)**2*(1+(w.age_days??240)/90)),sum=wells.reduce((s,w)=>s+weight(w),0);
 const depth=wells.reduce((s,w)=>s+w.latest.depth*weight(w),0)/sum;
 return {status:depth<=10?'favourable':depth<=20?'caution':'constraint',depth,n:wells.length,nearestKm:wells[0].d,wells:wells.map(w=>({name:w.name,date:w.latest.t,depth:w.latest.depth,km:w.d,source:w.source}))};
}
export function coverAt(at,land){
 const g=land?.grid;if(!g?.data||!g.res)return null;
 const x=Math.floor((at[0]-g.w)/g.res),y=Math.floor((g.n-at[1])/(g.resY||g.res));
 return x>=0&&y>=0&&x<g.W&&y<g.H?g.data[y*g.W+x]:null;
}
export function assessLand(at,live,origin,mode='water',record=null){
 const water=waterAt(at,live.gw),cover=coverAt(at,live.land),soilDistance=km(at,origin);
 const pg=live.soil?.phGrid,px=pg?Math.floor((at[0]-pg.w)/pg.res):-1,py=pg?Math.floor((pg.n-at[1])/(pg.resY||pg.res)):-1;
 const rawPh=pg?(px>=0&&py>=0&&px<pg.W&&py<pg.H?pg.data[py*pg.W+px]:null):soilDistance<=.25&&finite(live.soil?.phh2o)?live.soil.phh2o:null;
 const ph=finite(rawPh)&&rawPh>0&&rawPh<=14?rawPh:null;
 const soil=ph==null?'unknown':ph>=6&&ph<=7.5?'favourable':ph>=5&&ph<=8.5?'caution':'constraint';
 const excluded=[10,50,70,80,90,95,100].includes(cover);
 const agricultural=cover===40;
 const ownership=record?.owner_name&&record?.survey_number&&record?.source_url&&record?.record_date?'caution':'unknown';
 // Never fill unknown soil or irrigation rights from a site-wide prior.
 const suitability=excluded?'excluded':!agricultural||ph==null||water.depth==null?'unknown':soil==='constraint'||water.status==='constraint'?'constraint':'caution';
 const status=mode==='water'?water.status:mode==='soil'?soil:mode==='cover'?cover==null?'unknown':excluded?'excluded':agricultural?'favourable':'caution':mode==='ownership'?ownership:suitability;
 return {status,color:LAND_COLORS[status],water,mappedWater:waterDistance(at,live.osm),ph,cover,soilDistanceKm:soilDistance,ownership:ownership==='caution'?'Imported record — verify':'Unverified',record,notes:mode==='suitability'?'Screening only: irrigation entitlement, salinity, drainage and soil tests remain unverified. No green suitability award from proximity alone.':mode==='water'?'Interpolated monitoring depth; not bore yield, drilling depth or available irrigation supply.':mode==='soil'?'Modelled 250 m soil raster where available; a point-only observation is limited to 250 m. Not a laboratory fertility test.':mode==='cover'?'Raster sample at cell centre, not parcel-wide crop identification.':'Owner records require a survey number, source and date. Farmer/operator and legal owner may differ.'};
}
function clip(poly,axis,value,greater){
 const inside=p=>greater?p[axis]>=value:p[axis]<=value,out=[];
 for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length],ia=inside(a),ib=inside(b);if(ia)out.push(a);if(ia!==ib){const t=(value-a[axis])/(b[axis]-a[axis]);out.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);}}return out;
}
/** Advisor checklist for land evidence: what works, what is partial, what is still open. */
export function dueDiligence(live={}, counts={}, radius){
  const wells=(live.gw?.stations||[]).filter(w=>!w.qc&&Number.isFinite(w.latest?.depth));
  const usable=wells.filter(w=>(w.age_days??999)<=240).length;
  const farms=live.farms||[];
  const verifiedFarms=farms.filter(f=>f.record?.survey_number&&f.record?.owner_name&&f.record?.source_url&&f.record?.record_date).length;
  const hasGrid=!!live.land?.grid?.data;
  const hasSoil=live.soil?.phGrid||Number.isFinite(live.soil?.phh2o);
  const hasWaterGeom=(live.osm?.water||[]).some(w=>(w.geometry?.length||0)>1);
  const unknownShare=counts.unknown||0,total=Object.values(counts).reduce((s,n)=>s+n,0);
  return [
    {id:'cover',title:'Observed land cover',state:hasGrid?'ready':'open',detail:hasGrid?`Satellite class grid loaded for screening cells${radius?` inside ${radius} km`:''}.`:'Land-cover grid not loaded yet for this pin.',next:'Treat cropland cells as leads only; walk the parcel before lease talks.'},
    {id:'water',title:'Groundwater context',state:usable>=3?'ready':usable>0?'partial':'open',detail:usable?`${usable} usable monitoring well${usable===1?'':'s'} within screening distance.`:'Fewer than three recent wells — depth context stays unknown.',next:'Monitoring depth ≠ bore yield. Plan a test bore and seasonal water balance.'},
    {id:'canal',title:'Mapped surface water',state:hasWaterGeom?'partial':'open',detail:hasWaterGeom?'OSM canals/rivers are mapped nearby; irrigation entitlement is not asserted.':'No canal/river geometry returned in the live OSM extract.',next:'Ask the irrigation / RWS department for ayacut and lifting rights.'},
    {id:'soil',title:'Soil pH evidence',state:hasSoil?'partial':'open',detail:hasSoil?'Modelled or point soil pH is available locally.':'No local soil sample in the live extract.',next:'Lab test pH, EC and organic carbon on the candidate plot.'},
    {id:'ownership',title:'Ownership / survey records',state:verifiedFarms?'partial':farms.length?'partial':'open',detail:verifiedFarms?`${verifiedFarms} imported parcel(s) carry survey, owner, source and date.`:(farms.length?`${farms.length} parcel(s) imported but provenance incomplete.`:'No authorised parcel records imported.'),next:'Import Dharani/Bhoomi extracts or digitise the plot with Measure → Land (four corners).'},
    {id:'crop',title:'Crop identification',state:'open',detail:'No crop API is connected; cells never name Napier vs sugarcane vs paddy.',next:'Field visit or authorised crop layer before counting convertible acres as contracted supply.'},
    {id:'suitability',title:'Napier screening layer',state:total?(unknownShare/total>0.6?'partial':'ready'):'open',detail:total?`Screening cells: ${Object.entries(counts).map(([k,v])=>`${v} ${k}`).join(', ')}.`:'Turn on land intelligence to generate screening cells.',next:'Green/caution is evidence triage, not a greenfield approval.'},
  ];
}

export function landGrid(center,radius,live={},mode='water'){
 const r=Math.max(1,Math.min(50,+radius||1)),step=r<=10?.5:r<=25?1:2.5,kx=111.32*Math.cos(center[1]*Math.PI/180),ky=110.57;
 const circle=Array.from({length:96},(_,i)=>[r*Math.cos(i*Math.PI/48),r*Math.sin(i*Math.PI/48)]),features=[],details=new Map(),counts={};
 for(let y=-r;y<r;y+=step)for(let x=-r;x<r;x+=step){
  if(Math.hypot(x+step/2,y+step/2)>r+step)continue;
  let p=circle;for(const [axis,v,g] of [[0,x,true],[0,x+step,false],[1,y,true],[1,y+step,false]]){p=clip(p,axis,v,g);if(p.length<3)break;}if(p.length<3)continue;
  const at=[center[0]+p.reduce((s,c)=>s+c[0]/p.length,0)/kx,center[1]+p.reduce((s,c)=>s+c[1]/p.length,0)/ky],id='screen-'+features.length,A=assessLand(at,live,center,mode);
  const ring=p.map(c=>[center[0]+c[0]/kx,center[1]+c[1]/ky]);ring.push(ring[0]);details.set(id,{...A,id,at,kind:'Screening cell, not a land parcel',cellKm:step});
  features.push({type:'Feature',id,properties:{id,color:A.color,status:A.status},geometry:{type:'Polygon',coordinates:[ring]}});counts[A.status]=(counts[A.status]||0)+1;
 }
 // Imported real polygons retain their own record provenance and are drawn over cells.
 for(const [i,p] of (live.farms||[]).entries())if(['Polygon','MultiPolygon'].includes(p.geometry?.type)&&km(center,[p.lon,p.lat])<=r){const id='parcel-'+i,A=assessLand([p.lon,p.lat],live,center,mode,p.record);details.set(id,{...A,id,at:[p.lon,p.lat],kind:'Imported parcel — geometry/record unverified',name:p.name});features.push({type:'Feature',id,properties:{id,color:A.color,status:A.status,parcel:true},geometry:p.geometry});}
 return {geojson:{type:'FeatureCollection',features},details,counts,cellKm:step,mode,radius:r};
}
