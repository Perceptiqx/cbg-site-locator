/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
import {app,$,esc} from './app.js';
import {parseLatLon,fmtKm,km} from './lib/geo.js';
import {iconURL} from './lib/icons.js';
import {showFeature,showPoint} from './panel.js';
let INDEX=[],results=[],local=[],places=[],active=-1,timer,ctl,epoch=0,pending=null,pendingQuery='',busy=false,message='';
const norm=s=>String(s??'').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s.,-]/gu,' ');
export function buildSearchIndex(){INDEX=[];for(const id of app.order){const c=app.cfg[id];for(const f of app.raw[id]?.features||[]){const p=f.properties;INDEX.push({id,f,text:norm((c.search||['name']).map(k=>p[k]).join(' ')),name:norm(p.name)});}}}
function match(q){const toks=norm(q).split(/\s+/).filter(Boolean);if(!toks.length)return [];const center=app.map.getCenter().toArray();return INDEX.filter(x=>toks.every(t=>x.text.includes(t))).map(x=>({...x,s:(x.name.startsWith(toks[0])?0:1)+(x.f.geometry.type==='Point'?km(center,x.f.geometry.coordinates)/1000:.5)})).sort((a,b)=>a.s-b.s).slice(0,5);}
function render(){
 results=[...places,...local];const box=$('#results');const q=$('#q');q.setAttribute('aria-expanded',String(!!(results.length||busy||message)));q.setAttribute('aria-busy',String(busy));
 if(!results.length&&!busy&&!message){box.classList.remove('show');box.innerHTML='';return;}
 let html=busy?'<div class="search-note" role="status">Searching places and addresses…</div>':message?'<div class="search-note" role="status">'+esc(message)+'</div>':'';
 html+=results.map((r,i)=>{let row='';
 if((i===0&&r.type==='place')||(i===places.length&&r.type!=='place'))row+='<div class="res-h">'+(r.type==='place'?'Places & addresses':r.type==='coord'?'Coordinates':'CBG map records')+'</div>';
 if(r.type==='place'||r.type==='coord')return row+'<button class="res '+(i===active?'on':'')+'" role="option" aria-selected="'+(i===active)+'" data-i="'+i+'"><span class="res-i">⌖</span><span><b>'+esc(r.label)+'</b><small>'+esc(r.sub||'Latitude, longitude')+'</small></span></button>';
 const p=r.f.properties,c=app.cfg[r.id],src=iconURL(c.render==='icon'?c.icon(p):{shape:'circle',color:c.color,glyph:''});
 return row+'<button class="res '+(i===active?'on':'')+'" role="option" aria-selected="'+(i===active)+'" data-i="'+i+'"><img class="res-i" src="'+src+'" alt=""><span><b>'+esc(p.name)+'</b><small>'+esc(c.kind||c.label)+'</small></span></button>';
 }).join('');
 if(places.length)html+='<div class="search-attribution">Place data: OpenStreetMap / GeoNames</div>';
 box.innerHTML=html;box.classList.add('show');
}
function cancel(){clearTimeout(timer);ctl?.abort();epoch++;busy=false;pending=null;pendingQuery='';}
function choose(r){if(!r)return;cancel();$('#results').classList.remove('show');$('#q').setAttribute('aria-expanded','false');$('#q').value=r.label||r.f.properties.name;
 // Coordinates open the pin with no title (shell shows place or "Pinned site · lat, lon" once).
 if(r.type==='coord'){app.map.flyTo({center:r.pt,zoom:14});showPoint(r.pt,null);return;}
 if(r.type==='place'){app.map.flyTo({center:r.pt,zoom:14});showPoint(r.pt,r.label);return;}showFeature(r.id,r.f,{fly:true});
}
async function fetchPlaces(q){
 if(pendingQuery===q&&pending)return pending;
 ctl?.abort();ctl=new AbortController();const current=++epoch;pendingQuery=q;busy=true;message='';render();
 pending=(async()=>{try{const r=await fetch(import.meta.env.BASE_URL+'api/search?'+new URLSearchParams({q}),{signal:ctl.signal});const j=await r.json();if(!r.ok)throw Error(j.error||'Place search failed');if(current!==epoch||$('#q').value.trim()!==q)return;
 places=j.results||[];message=places.length?'':local.length?'No place matches. CBG records below.':'No places found. Add the district or try coordinates.';
 }catch(e){if(current===epoch&&e.name!=='AbortError')message=e.message;}finally{if(current===epoch){busy=false;pending=null;pendingQuery='';render();}}})();return pending;
}
/** Resolve the current query: coordinates first (same as the dropdown), then places. */
export async function submitSearch(raw = $('#q')?.value){
 const value=String(raw??'').trim();if(!value)return null;
 clearTimeout(timer);
 const ll=parseLatLon(value);
 if(ll){const hit={type:'coord',pt:ll,label:`${ll[1]}, ${ll[0]}`};local=[hit];places=[];choose(hit);return hit;}
 if(active>=0&&results[active]){choose(results[active]);return results[active];}
 if(local[0]?.type==='coord'){choose(local[0]);return local[0];}
 if(value.length<2)return null;
 await fetchPlaces(value);
 if($('#q').value.trim()===value&&places[0]){choose(places[0]);return places[0];}
 return null;
}
export function initSearch(){
 const q=$('#q');q.setAttribute('role','combobox');q.setAttribute('aria-autocomplete','list');q.setAttribute('aria-controls','results');$('#results').setAttribute('role','listbox');
 q.addEventListener('input',()=>{cancel();const v=q.value.trim();active=-1;places=[];message='';$('#q-clear').classList.toggle('show',!!v);const ll=parseLatLon(v);local=ll?[{type:'coord',pt:ll,label:ll[1]+', '+ll[0]}]:match(v).map(x=>({type:'feature',...x}));render();if(v)void import('./feasibility.js');if(v.length>=3&&!ll){busy=true;render();timer=setTimeout(()=>fetchPlaces(v),500);}});
 q.addEventListener('keydown',async e=>{
 if(e.key==='Escape'){cancel();$('#results').classList.remove('show');q.setAttribute('aria-expanded','false');return;}
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){if(!results.length)return;e.preventDefault();active=(active+(e.key==='ArrowDown'?1:-1)+results.length)%results.length;render();}
 else if(e.key==='Enter'){e.preventDefault();await submitSearch(q.value);}
 });
 q.addEventListener('focus',()=>{if(results.length||message)render();});
 $('#results').addEventListener('click',e=>{const b=e.target.closest('[data-i]');if(b)choose(results[+b.dataset.i]);});
 document.addEventListener('click',e=>{if(!e.target.closest('.searchbox')){cancel();$('#results').classList.remove('show');q.setAttribute('aria-expanded','false');}});
 $('#q-clear').onclick=()=>{cancel();q.value='';places=[];local=[];message='';active=-1;render();$('#q-clear').classList.remove('show');q.focus();};
 $('#btn-search').onclick=()=>{submitSearch(q.value);};
 document.addEventListener('data-changed',buildSearchIndex);buildSearchIndex();
}
