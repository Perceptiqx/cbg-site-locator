import {app,$,esc,toast} from './app.js';
import {store} from './lib/store.js';
import {modal} from './tools.js';
import {prepareFeatures,applyFilters} from './mapcore.js';
import {buildIndex} from './analysis.js';
import {clearLiveCache,setResearchPass} from './live.js';
import {clearLandCache} from './live/landcover.js';
import {clearEnvCache} from './live/env.js';
import {clearOsmCache} from './live/osm.js';
import {clearIndustryCache} from './live/industries.js';
import {locatorLayers} from '../shared/refresh-data.js';
let refreshing=false;
export function applyPublicSnapshot(s,{persist=false}={}) {
  if(!s||typeof s!=='object')return;
  const previous=store.get('publicSnapshot:v2');
  const incoming=Array.isArray(s.operatorUpdates)?s.operatorUpdates:[];
  const oldUpdates=Array.isArray(previous?.operatorUpdates)?previous.operatorUpdates:[];
  const updates=[...oldUpdates.filter(x=>!incoming.some(y=>y.id===x.id&&y.sourceLayer===x.sourceLayer)),...incoming];
  if(persist){s={...s,operatorUpdates:updates};if(previous)s={...previous,...s,layers:{...(previous.layers||{}),...(s.layers||{})},ga:s.ga||previous.ga,links:s.links||previous.links};}
  for(const [id,fc] of Object.entries(s.layers||{})){
    if(!['plants','ipsv'].includes(id)||!Array.isArray(fc?.features)||!fc.features.length)continue;
    if(!fc.features.every(f=>f?.geometry?.type==='Point'&&f.geometry.coordinates.length===2&&f.geometry.coordinates.every(Number.isFinite)&&f.properties?.id))continue;
    app.raw[id]=structuredClone(fc);prepareFeatures(id);applyFilters(id);
  }
  for(const id of ['cng','mother','cgs']){
    const rows=updates.filter(x=>x.id===id),expected=id==='cgs'?2:id==='mother'?2:1;
    if(rows.length!==expected)continue;
    const keep=(app.raw[id]?.features||[]).filter(f=>f.properties.operator!=='Megha City Gas');
    const next=rows.flatMap(x=>x.features);
    if(!next.length)continue;
    app.raw[id]={type:'FeatureCollection',features:[...keep,...structuredClone(next)]};prepareFeatures(id);applyFilters(id);
  }
  if(s.ga&&Object.keys(s.ga).length)app.ga=structuredClone(s.ga);
  if(s.links?.features){app.links=structuredClone(s.links);app.map.getSource('ov-links')?.setData(app.links);}
  app.refreshStatus=s.sources||[];
  if(s.refreshed_at)app.manifest={...app.manifest,last_refresh:s.refreshed_at};
  buildIndex(app);document.dispatchEvent(new CustomEvent('data-changed'));
  if(persist&&!store.set('publicSnapshot:v2',s))toast('Data updated for this visit; browser storage is full.',5000);
}
export function restorePublicSnapshot(){const s=store.get('publicSnapshot:v2');if(s)try{applyPublicSnapshot(s);}catch{store.del('publicSnapshot:v2');}}
function statusHTML(){return `<table class="cmp mini"><thead><tr><th>Source</th><th>Result</th></tr></thead><tbody>${(app.refreshStatus||[]).map(s=>`<tr><th><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.id)}</a></th><td>${esc(s.status)}${s.records!=null?` · ${s.records} records`:''}<small>${esc(s.source_date||s.checked_at||'')}${s.error?` · ${esc(s.error)}`:''}</small></td></tr>`).join('')}</tbody></table>`;}
export function showSettings(){
  modal(`<h2>Settings and data</h2><p>Saved sites and their scenarios stay in this browser. Nothing is pre-saved or uploaded as a site record.</p>
    <h3>Source refresh</h3><p class="hint">Live site work uses a two-job queue. Land statistics have independent annual-image and public-raster sources. <a href="data/source_catalog.json" target="_blank" rel="noopener">Land, water and industry source catalog</a> lists live APIs, official lookup portals and providers needing licensed access.</p><p>Fetch the public GOBARdhan locator and Megha station GIS. Each source reports its outcome; failed sources keep their last good data. Login-only endpoints are not accessed.</p>
    <button class="btn-primary" id="refresh-data" ${refreshing?'disabled':''}>${refreshing?'Refreshing…':'Refresh public data'}</button>
    <button class="chip" id="refresh-site-data">Clear live caches and refresh selected site</button>
    <p class="hint">Last refresh attempt: ${esc(app.manifest?.last_refresh||'Not run in this browser')}. Source dates are shown below. Bundled data: ${esc(app.manifest?.built||'unknown')}.</p>
    <div id="source-status">${statusHTML()}</div>
    <details><summary>Import an official portal export</summary><p>If the portal blocks server requests, open its <a href="https://gobardhan.gov.in/api/v1/public/locator" target="_blank" rel="noopener">public locator JSON</a> in your browser, save it and import it here. The schema is checked before replacing data.</p><input type="file" id="portal-import" accept=".json,application/json"></details>
    <h3>Industry connectors</h3><p>Selected sites automatically query government industrial plots and utilities, with district consent/Udyam lookups. <a href="docs/INDUSTRY_PIPELINES.md" target="_blank" rel="noopener">Pipeline and export guide</a>. Per-source status appears under Industries, residues and buyers.</p><div id="industry-key-status" class="hint">Checking connector access…</div><details><summary>What data.gov.in integration needs</summary><p>Use your personal account API key as <b>DATA_GOV_API_KEY</b> in this Vercel project’s Preview environment, then redeploy. Never put it in VITE_ variables or browser storage.</p><p>Udyam resource: <a href="https://data.gov.in/resource/list-msme-registered-units-under-udyam" target="_blank" rel="noopener">MSME unit list</a> · ID 8b68ae56-84cf-4728-a0a6-1be11028dea7. The connector supplies State and District filters automatically. Mineral-permit resources are unrelated to power-network or MSME coverage.</p><p>Government account access does not automatically provide every department’s private API. Extra datasets need their resource IDs, field schemas, dates and geographic resolution checked before use.</p></details><details><summary>data.gov.in integration check (passcode required)</summary><p class="hint">Tests the server key, authentication, expected columns, dataset update dates and pagination for every registered dataset. The key and records are never returned. An HTTP 200 alone is not counted as working.</p><button class="chip" id="datagov-check">Run integration check</button><div id="datagov-result"></div></details><h3>Research provider</h3><label class="inp"><span>Provider</span><select id="research-provider"><option value="openai">OpenAI web research</option><option value="anthropic">Anthropic web research</option></select></label>
    <div id="key-status" class="hint">Checking server configuration…</div>
    <label class="inp"><span>Unlock manual AI research for 8 hours</span><input id="research-pass" type="password" autocomplete="off"></label><button class="chip" id="save-research-pass">Use passcode</button>
    <p class="hint">API keys belong in the host's server environment: OPENAI_API_KEY, optional OPENAI_RESEARCH_MODEL, ANTHROPIC_API_KEY and RESEARCH_PASSCODE. They are never stored in browser storage or included in a build. After unlocking, research runs only when you click Run. Current, cited, bounded engineering estimates can update calculations; field measurements and confirmations remain separate.</p>`);
  $('#datagov-check').onclick=async()=>{const out=$('#datagov-result'),b=$('#datagov-check');b.disabled=true;out.innerHTML='<p class="hint">Checking data.gov.in…</p>';
    try{const r=await fetch('api/industries?kind=datagov&refresh=1',{cache:'no-store'}),d=await r.json();if(!r.ok)throw new Error(d.error||'Check failed');
      out.innerHTML=`<p><b>Key:</b> ${d.configured?'configured':'not configured'} · <b>Authentication:</b> ${esc(d.auth)} · checked ${esc(d.checkedAt)}</p><p class="hint">${esc(d.message)}</p><table class="cmp mini"><thead><tr><th>Dataset</th><th>Status</th><th>Detail</th></tr></thead><tbody>${d.datasets.map(x=>`<tr><th>${esc(x.title||x.id)}<small>${esc(x.resolution||'')}</small></th><td>${esc(x.status)}</td><td><small>${x.error?esc(x.error):`${x.total??'–'} rows · updated ${esc(x.updatedAt?.slice(0,10)||'unknown')} · pagination ${esc(x.pagination||'–')}${x.missingFields?.length?' · missing columns: '+esc(x.missingFields.join(', ')):''}`}</small></td></tr>`).join('')}</tbody></table>`;
    }catch(e){out.innerHTML=`<p class="err">${esc(e.message)}</p>`;}finally{b.disabled=false;}};
  $('#research-provider').value=store.get('researchProvider','openai');
  $('#research-provider').onchange=e=>{store.set('researchProvider',e.target.value);document.dispatchEvent(new CustomEvent('research-provider-changed'));};
  $('#save-research-pass').onclick=async()=>{try{await setResearchPass($('#research-pass').value);$('#research-pass').value='';toast('Manual AI research unlocked for 8 hours');}catch(e){toast(e.message,6000);}};
  fetch('api/config',{cache:'no-store'}).then(r=>r.json()).then(c=>{const k=$('#industry-key-status');if(k)k.textContent='Udyam API key: '+(c.industry?.udyam?'configured':'required')+'; FSSAI authorised feed: '+(c.industry?.fssai?'configured':'not supplied')+'; operator disclosure feed: '+(c.industry?.disclosures?'configured':'bundled references only')+'. Public GIS connectors require no API key.';const e=$('#key-status');if(e)e.textContent=`Server configuration: OpenAI ${c.research?.openai?'configured':'missing key'}; Anthropic ${c.research?.anthropic?'configured':'missing key'}; research passcode ${c.research?.passcode?'configured':'missing'}.`;}).catch(()=>{const e=$('#key-status');if(e)e.textContent='Server configuration unavailable. Start with npm run dev or deploy the API functions.';});
  $('#refresh-data').onclick=async()=>{
    if(refreshing)return;refreshing=true;const b=$('#refresh-data');b.disabled=true;b.textContent='Fetching sources…';
    try{const r=await fetch('api/refresh',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});const s=await r.json();if(!r.ok)throw new Error(s.error||`HTTP ${r.status}`);
      applyPublicSnapshot(s,{persist:true});clearLiveCache();clearIndustryCache();clearOsmCache();clearLandCache();clearEnvCache();document.dispatchEvent(new CustomEvent('site-data-refresh'));
      const n=s.sources.filter(x=>x.status==='updated').length;toast(n?`${n} source groups updated; review source status.`:'No sources updated; previous data retained.',5000);
      const el=$('#source-status');if(el)el.innerHTML=statusHTML();
    }catch(e){toast(e.message,6000);const el=$('#source-status');if(el)el.textContent=e.message;}finally{refreshing=false;const el=$('#refresh-data');if(el){el.disabled=false;el.textContent='Refresh public data';}}
  };
  $('#refresh-site-data').onclick=()=>{clearLiveCache();clearIndustryCache();clearOsmCache();clearLandCache();clearEnvCache();document.dispatchEvent(new CustomEvent('site-data-refresh'));toast('Live caches cleared; selected site is reloading.');};
  $('#portal-import').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>15e6)throw new Error('Export exceeds 15 MB');const l=locatorLayers(JSON.parse(await file.text()));
    const s={...l,layers:{plants:l.plants,ipsv:l.ipsv},refreshed_at:new Date().toISOString(),sources:[{id:'gobardhan',status:'imported',source_date:l.generatedAt,url:'https://gobardhan.gov.in/api/v1/public/locator'}]};applyPublicSnapshot(s,{persist:true});document.dispatchEvent(new CustomEvent('site-data-refresh'));$('#source-status').innerHTML=statusHTML();toast('Official export validated and loaded.');}catch(err){toast(err.message,6000);}};
}
export function initSettings(){ $('#btn-settings').onclick=showSettings; }
// Load cached public data immediately, then refresh stale snapshots without blocking the map.
export async function refreshOnStart(){
  const last=store.get('publicSnapshot:v2');
  if(last&&Date.now()-Date.parse(last.refreshed_at)<6*3600000)return;
  try{const r=await fetch('api/refresh',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});if(!r.ok)return;const s=await r.json();applyPublicSnapshot(s,{persist:s.sources?.some(x=>x.status==='updated')});document.dispatchEvent(new CustomEvent('site-data-refresh'));}catch{/* Bundled/last good data stays usable. Settings exposes retry. */}
}
