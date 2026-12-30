import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {fetchJSON,fetchT} from './util.js';
import {fetchApiicJson} from './apiic-fetch.js';
import {bounds,normalizeIndustry,field,text,safeURL} from '../../shared/industry-model.js';
import {fetchDataset} from './datagov.js';
export const TGRAC='https://tgrac.telangana.gov.in/arcgis/rest/services/TGIIC_Folder/Industrial_Infrastructure_Layers/MapServer/4';
export const APIIC='https://gisviewer.apiic.in/geoserver/apiic/ows';
export const UDYAM_RESOURCE='8b68ae56-84cf-4728-a0a6-1be11028dea7';
const env=k=>globalThis.process?.env?.[k];
function readSnapshotJson(name){
 try{return JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)),`../../public/data/snapshots/${name}`),'utf8'));}
 catch{return null;}
}
export async function arcgisPlots(pt,r){
 const query={f:'json',where:'1=1',geometry:JSON.stringify({xmin:bounds(pt,r)[0],ymin:bounds(pt,r)[1],xmax:bounds(pt,r)[2],ymax:bounds(pt,r)[3],spatialReference:{wkid:4326}}),geometryType:'esriGeometryEnvelope',inSR:'4326',spatialRel:'esriSpatialRelIntersects'};
 const ids=await fetchJSON(TGRAC+'/query?'+new URLSearchParams({...query,returnIdsOnly:'true'}),{},9000);
 if(ids.error||!Array.isArray(ids.objectIds))throw Error('TGRAC object-ID query unavailable');
 const records=[],wanted=[...new Set(ids.objectIds)].filter(Number.isFinite).sort((a,b)=>a-b).slice(0,2400);
 for(let i=0;i<wanted.length;i+=200){
  const j=await fetchJSON(TGRAC+'/query?'+new URLSearchParams({f:'json',objectIds:wanted.slice(i,i+200).join(','),outFields:'OBJECTID_1,entreprene,line_of_ac,district,mandal,indus_park,plot_numbe,status_of_',returnGeometry:'true',outSR:'4326'}),{},9000);
  if(j.error||!Array.isArray(j.features)||j.exceededTransferLimit)throw Error('TGRAC batch incomplete');
  for(const f of j.features){const g=f.geometry;records.push({...f,geometry:g?.rings?{type:'Polygon',coordinates:g.rings}:g&&Number.isFinite(g.x)?{type:'Point',coordinates:[g.x,g.y]}:null});}
 }
 return {records,limited:ids.objectIds.length>wanted.length,matched:ids.objectIds.length,date:null};
}
export async function wfs(layer,pt,r,{limit=500,pages=3}={}){
 const records=[];let limited=false,offset=0,total;const seen=new Set();
 for(let n=0;n<pages;n++){
  const q=new URLSearchParams({service:'WFS',version:'2.0.0',request:'GetFeature',typeNames:'apiic:'+layer,outputFormat:'application/json',srsName:'EPSG:4326',bbox:bounds(pt,r).join(',')+',EPSG:4326',count:String(limit),...(layer==='plots'?{sortBy:'OGR_FID A'}:{}),...(n?{startIndex:String(offset)}:{})});
  // Pin APIIC cert chain only; never disable TLS globally.
  const j=await fetchApiicJson(APIIC+'?'+q,{timeoutMs:8500});if(j.type!=='FeatureCollection'||!Array.isArray(j.features))throw Error('APIIC '+layer+' schema unavailable');
  let added=0;for(const f of j.features){const id=f.id??JSON.stringify([f.properties,f.geometry]);if(!seen.has(id)){seen.add(id);records.push(f);added++;}}
  if(n&&!added&&j.features.length)throw Error('APIIC pagination repeated a page');
  offset+=j.features.length;total=Number(j.numberMatched??j.totalFeatures);
  if(!j.features.length||(Number.isFinite(total)?offset>=total:j.features.length<limit))return {records,limited:false,matched:Number.isFinite(total)?total:records.length};
  limited=true;
 }
 return {records,limited,matched:Number.isFinite(total)?total:null};
}
export const apiicPlots=(pt,r)=>wfs('plots',pt,r);
export function parseTables(html){
 const clean=String(html).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
 const decode=s=>text(s).replace(/&amp;/g,'&').replace(/&nbsp;|&#160;/g,' ').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Math.min(0x10ffff,+n)));
 const tables=[];for(const table of clean.match(/<table\b[^>]*>[\s\S]*?<\/table>/gi)||[]){
  const rows=(table.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)||[]).map(tr=>(tr.match(/<t[dh]\b[^>]*>[\s\S]*?<\/t[dh]>/gi)||[]).map(decode));
  const hi=rows.findIndex(row=>row.some(v=>/industry name|enterprise.?name|name of.*industry/i.test(v))&&row.some(v=>/address|industry type|activity/i.test(v)));
  if(hi<0)continue;const header=rows[hi];for(const row of rows.slice(hi+1))if(row.length>=header.length)tables.push(Object.fromEntries(header.map((h,i)=>[h,row[i]])));
 }
 return tables;
}
async function ocmmsSnapshot(state,district){
 const j=readSnapshotJson('ocmms.json'); if(!j) return null;
 const key=`${state}|${district}`;
 const rows=(j.records||[]).filter(x=>x._state===state&&x._district===district);
 if(!rows.length && j.districts?.[key]) return {records:[],status:'snapshot',snapshotDate:j.snapshotDate||j.districts[key].snapshotDate,message:`OCMMS snapshot ${j.snapshotDate||''} (empty for this district). Refresh with scripts/data/fetchers/ocmms_snapshot.mjs.`};
 if(!rows.length) return {records:[],status:'snapshot',snapshotDate:j.snapshotDate||null,message:`OCMMS snapshot ${j.snapshotDate||'dated'}; no rows for this district yet.`};
 return {records:rows,status:'snapshot',snapshotDate:j.snapshotDate||null,message:`OCMMS snapshot ${j.snapshotDate||'dated'}; live portal blocked from this host.`};
}
export async function ocmms(state,district){
 if(!['Telangana','Andhra Pradesh'].includes(state)||!district) return {records:[],status:'needs-district',message:'District resolution needed before consent lookup'};
 const q=new URLSearchParams({application:'totalApp',district:district.toUpperCase(),state,status:'consent',yearFrom:'2014',yearTo:String(new Date().getUTCFullYear())});
 let last;
 for(const host of ['https://ocmms.nic.in','https://www.ocmms.nic.in']){
  try{const r=await fetchT(host+'/OCMMS_NEW/getData.action?'+q,{},7500);if(!r.ok)throw Error('HTTP '+r.status);const html=await r.text();if(html.length>5e6)throw Error('OCMMS report too large');const records=parseTables(html);if(!records.length)throw Error('No validated industry table returned; portal may require an export');return {records,limited:/next|pagination|page\s+\d+\s+of/i.test(html),status:'updated',message:'Consent application addresses may be offices; unlocated rows are not map pins.'};}catch(e){last=e;}
 }
 const snap=await ocmmsSnapshot(state,district);
 if(snap) return snap;
 throw Error('OCMMS public report unavailable: '+last.message);
}
export async function udyam(state,district){
 if(!env('DATA_GOV_API_KEY'))return {records:[],status:'needs-key',message:'DATA_GOV_API_KEY required; no sample data is presented as a district inventory.'};
 if(!district||!state)return {records:[],status:'needs-district',message:'District resolution needed'};
 let d;
 try{d=await fetchDataset('udyam-units',{filters:{State:state.toUpperCase(),District:district.toUpperCase()},pageSize:1000,maxPages:3,refresh:true});}
 catch(e){throw Error(e.status==='unauthorised'?'data.gov.in rejected DATA_GOV_API_KEY (unauthorised); generate a new personal key':e.status==='unavailable'||e.status==='rate-limited'?e.message:'Udyam unit-list schema unavailable: '+e.message);}
 const records=d.records.filter(r=>text(field(r,'State')).toLowerCase()===state.toLowerCase()&&text(field(r,'District')).toLowerCase()===district.toLowerCase());
 if(d.records.length&&!records.length)throw Error('Udyam pagination/filter validation failed: rows are outside the requested district');
 const status=d.stale?'stale':d.status==='empty'?'updated':d.status==='partial'||d.truncated?'limited':'updated';
 return {records,limited:d.truncated||d.status==='partial',matched:d.total,status,message:d.status==='schema-mismatch'?'Udyam columns changed: missing '+d.missingFields.join(', '):d.updatedAt?'Dataset updated '+d.updatedAt.slice(0,10)+'; addresses are not map pins.':'Addresses are not map pins.'};
}
// Admin-configured authorised JSON exports, including FSSAI and operator disclosures.
// URLs never come from visitors. No CAPTCHA/session/restricted API is circumvented.
export async function configuredFeed(sourceId){
 const name={fssai:'FSSAI_INDUSTRY_FEED_URL',disclosures:'INDUSTRY_DISCLOSURES_FEED_URL'}[sourceId],url=name&&env(name);
 if(!url)return {records:[],status:'needs-access',message:sourceId==='fssai'?'Authorised FSSAI export/feed required; CAPTCHA search is not bulk access.':'Operator disclosure pipeline uses the dated bundled snapshot; configure an approved JSON feed to enrich it.'};
 const parsed=safeURL(url);if(!parsed)throw Error('Export feed must use HTTPS');
 const h=new URL(parsed).hostname;if(/localhost|\.local$|^\d+\.|^\[/.test(h))throw Error('Export feed host must be public');
 const j=await fetchJSON(parsed,{},9000),records=Array.isArray(j)?j:j.records;
 if(!Array.isArray(records)||records.length>10000)throw Error('Export feed must contain at most 10000 records');
 return {records,limited:false};
}
export async function connector(id,ctx){
 const result=await ({tgrac:()=>arcgisPlots(ctx.pt,ctx.radius),apiic:()=>apiicPlots(ctx.pt,ctx.radius),ocmms:()=>ocmms(ctx.state,ctx.district),udyam:()=>udyam(ctx.state,ctx.district),fssai:()=>configuredFeed('fssai'),disclosures:()=>configuredFeed('disclosures')})[id]();
 const urls={tgrac:TGRAC,apiic:APIIC,ocmms:'https://ocmms.nic.in/OCMMS_NEW/deshboard.jsp',udyam:'https://data.gov.in/resource/list-msme-registered-units-under-udyam',fssai:'https://foscos.fssai.gov.in/',disclosures:'https://www.godrejagrovet.com/businesses/oil-palm-business'};
 const source={id,url:urls[id],state:id==='apiic'?'Andhra Pradesh':id==='tgrac'?'Telangana':ctx.state};
 return {...result,records:result.records.map(r=>normalizeIndustry(r,source)).filter(Boolean),url:source.url};
}
