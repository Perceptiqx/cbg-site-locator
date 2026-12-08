// Public-source adapters, shared by Settings refresh and the offline rebuild command.
export { KVKS_URL, kvkLayers, gobardhanLayerIds, classifyGobardhanFeature } from './gobardhan-features.js';
export const LOCATOR_URL='https://gobardhan.gov.in/api/v1/public/locator';
export const MEGHA_URL='https://mcgdplgis.com/server/rest/services/MeghaGas_Stations_for_Public_View/MapServer';
const fc=features=>({type:'FeatureCollection',features});
const aptg=s=>/andhra pradesh|telangana/i.test(s||'');
const num=v=>v==null||v===''?null:Number.isFinite(+v)?+v:null;
const valid=p=>num(p.lat)!=null&&num(p.lng)!=null&&+p.lat>=5&&+p.lat<=38&&+p.lng>=66&&+p.lng<=99;
const pt=(c,p)=>({type:'Feature',geometry:{type:'Point',coordinates:c},properties:p});
export function distance([lo,la],[x,y]) {const r=Math.PI/180,a=Math.sin((y-la)*r/2)**2+Math.cos(la*r)*Math.cos(y*r)*Math.sin((x-lo)*r/2)**2;return 12742.0176*Math.asin(Math.sqrt(Math.min(1,a)));}
export function validateLocator(raw) {
  const j=raw?.data?.plants?raw.data:raw;
  if(!j||!Array.isArray(j.plants)||!Array.isArray(j.clusters)||!Array.isArray(j.gaResidualCapacities))throw new Error('Portal schema changed: expected plants, clusters and gaResidualCapacities. Existing data retained.');
  if(!j.plants.length||!j.clusters.length||!j.gaResidualCapacities.length)throw new Error('Portal returned an empty dataset; existing data retained.');
  const plants=j.plants.filter(valid),clusters=j.clusters.filter(valid);
  if(plants.length<j.plants.length*0.8||clusters.length<j.clusters.length*0.8)throw new Error('Too many invalid coordinates; existing data retained.');
  if(!plants.some(p=>aptg(p.state))||!clusters.some(p=>aptg(p.state)))throw new Error('AP/Telangana coverage missing; existing data retained.');
  if(!j.gaResidualCapacities.some(g=>aptg(g.stateName)&&g.gaId&&num(g.residualCapacityTpd)!=null))throw new Error('GA capacities missing or invalid.');
  return {...j,plants,clusters};
}
export function locatorLayers(raw) {
  const j=validateLocator(raw), radius=num(j.clusterRadiusKm)||75;
  const plants=j.plants.filter(p=>Number.isFinite(+p.lat)&&Number.isFinite(+p.lng)&&+p.lat&&+p.lng), local=plants.filter(p=>aptg(p.state)), clusters=j.clusters.filter(c=>aptg(c.state)||local.some(p=>distance([+c.lng,+c.lat],[+p.lng,+p.lat])<=radius));
  const tap=j.clusters.filter(c=>c.tapOffAvailable===true||c.tapOffAvailable==='true');
  const nearest=p=>tap.map(c=>({c,d:distance([+p.lng,+p.lat],[+c.lng,+c.lat])})).sort((a,b)=>a.d-b.d)[0];
  const links=[];
  const ipsv=fc(clusters.map(c=>{
    const near=j.plants.map(p=>({p,d:distance([+c.lng,+c.lat],[+p.lng,+p.lat])})).filter(x=>x.d<=radius).sort((a,b)=>a.d-b.d);
    for(const {p,d} of near)links.push({type:'Feature',geometry:{type:'LineString',coordinates:[[+c.lng,+c.lat],[+p.lng,+p.lat]]},properties:{cluster:c.code,plant:p.plantId,km:+d.toFixed(2),tpd:num(p.capacityTpd)}});
    const yes=c.tapOffAvailable===true||c.tapOffAvailable==='true';
    return pt([+c.lng,+c.lat],{id:c.code,code:c.code,name:c.name,state:c.state,district:c.district,tapoff:yes,tapoff_label:yes?'Tap-off listed; acceptance unconfirmed':'No tap-off listed',status:c.status,network:c.pipelineNetwork,pipeline:c.pipelineName,operator:c.gridPipelineOperator,
      member_plants:num(c.memberPlantCount),plants_75km:near.length,tpd_75km:near.reduce((s,x)=>s+(num(x.p.capacityTpd)||0),0),operational_75km:near.filter(x=>x.p.status==='operational').length,precision:'GOBARdhan public locator',source:LOCATOR_URL,source_date:j.generatedAt||null});
  }));
  const pf=fc(plants.map(p=>{const n=nearest(p);return pt([+p.lng,+p.lat],{id:p.plantId,code:p.plantId,name:String(p.name||'Unnamed plant').replace(/^P-[A-Z0-9]+-/,''),state:p.state,district:p.district,tehsil:p.tehsil,village:p.village,status:String(p.status||'unknown').replace(/_/g,' '),tpd:num(p.capacityTpd),feedstock:p.feedstockCategory,ga_code:String(p.gaId||''),ga:p.gaName,cluster_status:p.clusterStatus,
    nearest_tapoff:n?.c.name,nearest_tapoff_code:n?.c.code,nearest_tapoff_pipeline:n?.c.pipelineNetwork,nearest_tapoff_km:n?+n.d.toFixed(2):null,precision:'GOBARdhan public locator',source:LOCATOR_URL,source_date:j.generatedAt||null});}));
  const ga=Object.fromEntries(j.gaResidualCapacities.filter(g=>g.gaId).map(g=>[g.gaId,{id:g.gaId,name:g.gaName,state:g.stateName,cgd:g.cgdEntityName,intake_tpd:num(g.intakeCapacityTpd),committed_tpd:num(g.committedOfftakeTpd),residual_tpd:num(g.residualCapacityTpd),category:g.category,source:LOCATOR_URL,source_date:j.generatedAt||null}]));
  return {ipsv,plants:pf,links:fc(links),ga,generatedAt:j.generatedAt||null};
}
const GA={cgd_krishna:'5.06',cgd_khammam:'9.68',cgd_nalgonda:'9.73',cgd_rangareddy:'9.72',cgd_warangal:'9.70',cgd_mahabubnagar:'11.55'};
export function meghaLayer(rows,layer) {
  const id=layer===0?'cng':layer===1?'mother':layer===2?'mother':'cgs';
  const features=rows.filter(f=>{const a=f.attributes||{};return GA[String(a.ga_name||'').toLowerCase()]||aptg(a.state_name||a.state);}).map((f,i)=>{const a=f.attributes||{},pair=String(a.coordinates||'').split(',').map(Number),lat=num(a.latitude??a.lat??f.geometry?.y??(pair.length===2?pair[0]:null)),lon=num(a.longitude??a.lng??f.geometry?.x??(pair.length===2?pair[1]:null));if(lat==null||lon==null||lat<5||lat>38||lon<66||lon>99)return null;
    const operational=/^operational$/i.test(a.status||''),status=operational?'Operational':String(a.status||'Unknown');
    return pt([lon,lat],{id:`megha-${layer}-${a.OBJECTID??a.objectid??i}`,name:a.ro_name||a.name||'Megha station',operator:'Megha City Gas',ga:a.ga_name||'',ga_code:GA[String(a.ga_name||'').toLowerCase()]||'',status,stage:operational?'Operational':/proposed/i.test(status)?'Proposed':/wip|construction/i.test(status)?'Under construction':'Unknown',district:a.district_name,station_type:String(a.ro_type||''),precision:'Operator GIS',source:MEGHA_URL,source_date:new Date().toISOString()});
  }).filter(Boolean);
  if(rows.length && !features.length)throw new Error(`Megha layer ${layer}: no valid station coordinates`);
  return {id,features,sourceLayer:layer};
}
