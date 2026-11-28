import {json,fail,fetchJSON} from './_lib/util.js';
import {LOCATOR_URL,MEGHA_URL,locatorLayers,meghaLayer} from '../shared/refresh-data.js';
let cached=null,inflight=null;
const TTL=60000;
async function megha(layer){
  const all=[], signal=AbortSignal.timeout(42000);
  for(let offset=0;offset<12000;offset+=1000){
    const q=new URLSearchParams({where:'1=1',outFields:'*',returnGeometry:'true',outSR:'4326',f:'json',resultOffset:String(offset),resultRecordCount:'1000'});
    const j=await fetchJSON(`${MEGHA_URL}/${layer}/query?${q}`,{signal},18000);
    if(j.error||!Array.isArray(j.features))throw new Error(j.error?.message||'GIS schema changed');
    all.push(...j.features);if(!j.exceededTransferLimit)return meghaLayer(all,layer);
  }
  throw new Error('GIS pagination limit exceeded; layer retained');
}
export async function refreshSources(){
  const started=new Date().toISOString();
  const jobs=[['gobardhan',()=>fetchJSON(LOCATOR_URL,{},22000).then(locatorLayers)],...[0,1,2,3,4].map(n=>[`megha-${n}`,()=>megha(n)])];
  const settled=await Promise.allSettled(jobs.map(([,fn])=>fn()));
  const sources=[],layers={},operatorUpdates=[];let portal=null;
  settled.forEach((r,i)=>{const id=jobs[i][0];if(r.status==='fulfilled'){
    if(id==='gobardhan'){portal=r.value;Object.assign(layers,{plants:portal.plants,ipsv:portal.ipsv});}
    else operatorUpdates.push(r.value);
    sources.push({id,status:'updated',checked_at:started,source_date:id==='gobardhan'?portal.generatedAt:started,url:id==='gobardhan'?LOCATOR_URL:MEGHA_URL,records:id==='gobardhan'?portal.plants.features.length:r.value.features.length});
  }else sources.push({id,status:'failed',checked_at:started,error:r.reason.message,url:id==='gobardhan'?LOCATOR_URL:MEGHA_URL});});
  // Keep non-machine-readable sources visible rather than marking a re-download as a data update.
  for(const [id,url] of [['BGL','https://engage.bglgas.com/FrontPage.aspx?pid=2'],['Torrent','https://torrentgas.com/User/Info/BusinessAreas'],['MNGL','https://mngl.in/cng/cylinders-filling-stations'],['IndianOil / Godavari / AGP','https://pngrb.gov.in/']])sources.push({id,status:'manual-review',url,error:'No validated structured adapter. Existing snapshot retained; import verified coordinates to update.'});
  return {refreshed_at:started,layers,operatorUpdates,ga:portal?.ga,links:portal?.links,generatedAt:portal?.generatedAt,sources};
}
export async function GET(){return json({sources:['GOBARdhan public locator','Megha public GIS (five layers)'],fallback:'Last successful browser snapshot, then bundled data',privateEndpoints:false});}
export async function POST(request){
  const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)return fail('Same-origin refresh required',403);
  if(cached&&Date.now()-cached.t<TTL)return json({...cached.v,reused:true});
  try{if(!inflight)inflight=refreshSources().then(v=>{if(v.sources.some(x=>x.status==='updated'))cached={t:Date.now(),v};return v;}).finally(()=>{inflight=null;});return json(await inflight);}
  catch(e){return fail(`Refresh failed: ${e.message}. Existing data retained.`,502);}
}
