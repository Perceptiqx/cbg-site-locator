import {app,$,esc} from './app.js';
import {MAP_GROUPS,groupState,groupCount} from './product-state.js';
import {setVisible,applyFilters} from './mapcore.js';
import {refreshLayersPanel} from './layers-panel.js';
import {closePanel} from './panel.js';
import {showCompare} from './tools.js';
export function initProduct(){
 const render=()=>{
  $('#map-toggles').innerHTML=MAP_GROUPS.map(g=>{const s=groupState(g,app.visible);return `<button class="map-toggle ${s}" data-map-group="${g.id}" aria-pressed="${s==='mixed'?'mixed':s==='on'}" title="${esc(g.note)}"><i style="--swatch:${g.color}"></i>${g.label}<small>${groupCount(g,app.raw).toLocaleString('en-IN')}</small></button>`;}).join('');
  $('#map-counts').innerHTML=[['ipsv','Injection / valve points'],['cng','Mapped gas stations'],['plants','Registered plants']].map(([id,label])=>`<div><strong>${(app.raw[id]?.features.length||0).toLocaleString('en-IN')}</strong><span>${label}</span></div>`).join('');
  const groups=MAP_GROUPS.filter(g=>groupState(g,app.visible)!=='off');
  $('#map-layer-status').textContent=groups.length?`${groups.length} map groups shown`:'Map ready';
  $('#layer-badge').textContent=groups.length||'';
  $('#map-legend').innerHTML=groups.length?groups.map(g=>`<span><i style="--swatch:${g.color}"></i>${g.label}</span>`).join(''):'Click any spot to analyse a site. Layers are optional.';
 };
 const toggle=(group,on)=>{for(const id of group.layers)if(app.cfg[id]){if(on){delete app.facets[id];delete app.range[id];applyFilters(id);}setVisible(id,on);}refreshLayersPanel();render();};
 $('#map-toggles').addEventListener('click',e=>{const b=e.target.closest('[data-map-group]');if(!b)return;const g=MAP_GROUPS.find(g=>g.id===b.dataset.mapGroup);if(g)toggle(g,groupState(g,app.visible)!=='on');});
 $('#btn-show-network').onclick=()=>{for(const g of MAP_GROUPS.slice(0,3))toggle(g,true);document.body.classList.add('exploring');};
 $('#btn-clear-layers').onclick=()=>{for(const g of MAP_GROUPS)toggle(g,false);};
 $('#btn-start-search').onclick=()=>{$('#q').focus();};
 $('#btn-explore-map').onclick=()=>document.body.classList.add('exploring');
 $('#btn-layers').addEventListener('click',()=>{$('#quick-layers').open=false;});
 document.addEventListener('click',e=>{if(!e.target.closest('.header-menu'))document.querySelectorAll('.header-menu').forEach(d=>d.open=false);});
 $('#quick-tools').querySelector('.toolbar').addEventListener('click',()=>{$('#quick-tools').open=false;});
 $('#btn-home').onclick=()=>{closePanel();document.body.classList.remove('exploring');};
 $('#btn-shortlist').onclick=showCompare;
 $('#btn-product-help').onclick=()=>$('#btn-help').click();
 document.addEventListener('data-changed',render);document.addEventListener('change',e=>{if(e.target.closest('#layers'))render();});
 document.addEventListener('map-visibility',render);render();
}
