// Right-hand drawer: base maps, 3D, analysis overlays, layer toggles, filters, legends.
import { app, $, $$, esc, toast } from './app.js';
import { BASEMAPS } from './config/basemaps.js';
import { iconURL } from './lib/icons.js';
import { setVisible, applyFilters, setBasemap, setTerrain, setOpportunity, clearRings } from './mapcore.js';
import { scoreGrid } from './analysis.js';
import { removeUserLayer, resetPortalView } from './tools.js';

const open = new Set(); // expanded layer rows

const swatch = c => c.render === 'icon' ? iconURL(c.icon(app.raw[c.id]?.features[0]?.properties || {}))
  : iconURL({ shape: c.render === 'line' ? 'square' : 'circle', color: c.color, glyph: '' });

let opportunityJob=0;
export async function computeOpportunity() {
  const job=++opportunityJob,b=app.map.getBounds();
  const w=Math.max(b.getWest(),76.5),e=Math.min(b.getEast(),85),s=Math.max(b.getSouth(),12.4),n=Math.min(b.getNorth(),20);
  if(w>=e||s>=n)return toast('Move the map over Andhra Pradesh or Telangana first.');
  const step=Math.max((e-w)/45,(n-s)/45,0.008),features=[];
  toast('Computing gas-access surface…');
  for(let lat=s;lat<n;lat+=step){
    if(job!==opportunityJob||!app.visible._opp)return;
    features.push(...scoreGrid([w,lat,e,Math.min(n,lat+step)],step).features);
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  if(job===opportunityJob&&app.visible._opp){setOpportunity({type:'FeatureCollection',features});toast(`Gas-access surface: ${features.length} cells. This is not a full feasibility score.`);}
}
export const cancelOpportunity=()=>{opportunityJob++;};

function facetHTML(id, c) {
  const feats = app.raw[id].features;
  let out = '';
  const legend = typeof c.legend === 'function' ? c.legend(feats) : c.legend;
  if (legend?.length) out += `<div class="legend">${legend.map(([k, v]) => `<span><i style="background:${v};${v === '#ffffff' ? 'border:2px solid #5f6368' : ''}"></i>${esc(k)}</span>`).join('')}</div>`;
  for (const fct of c.facets || []) {
    const counts = {};
    for (const f of feats) { const v = String(f.properties[fct.field] ?? '—'); counts[v] = (counts[v] || 0) + 1; }
    const sel = app.facets[id]?.[fct.field];
    const vals = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    out += `<div class="facet"><div class="facet-h">${esc(fct.label)}<span><button class="link" data-all="${id}|${fct.field}">All</button> · <button class="link" data-none="${id}|${fct.field}">None</button></span></div>
      ${vals.map(([v, n]) => `<label class="chk"><input type="checkbox" data-facet="${id}|${esc(fct.field)}" value="${esc(v)}" ${!sel || sel.has(v) ? 'checked' : ''}> <span>${esc(v)}</span><em>${n}</em></label>`).join('')}</div>`;
  }
  if (c.range) {
    const v = app.range[id] || 0;
    out += `<div class="facet"><div class="facet-h">${esc(c.range.label)}<b data-rv="${id}">${v}</b></div>
      <input type="range" min="0" max="${c.range.max}" step="${c.range.step}" value="${v}" data-range="${id}"></div>`;
  }
  return out;
}

export function refreshLayersPanel() {
  const el = $('#layers-body'); if (!el) return;
  const groups = {};
  for (const id of app.order) (groups[app.cfg[id].group] ||= []).push(id);
  el.innerHTML = `
    <section><button class="chip" id="reset-all-filters">Reset filters and selection</button></section><section><h4>Base map</h4>
      <div class="bm-grid">${BASEMAPS.map(b => `<button class="bm ${app.basemap === b.id ? 'on' : ''}" data-bm="${b.id}"><i style="background:${b.thumb}"></i>${esc(b.label)}</button>`).join('')}</div>
      <label class="sw"><input type="checkbox" id="t-3d" ${app.terrain ? 'checked' : ''}><span></span>3D terrain and hillshade</label>
      <label class="sw"><input type="checkbox" data-vis="_states" ${app.visible._states !== false ? 'checked' : ''}><span></span>State boundaries</label>
    </section>
    <section><h4>Analysis</h4>
      <label class="sw"><input type="checkbox" data-vis="_opp" ${app.visible._opp ? 'checked' : ''}><span></span>Opportunity surface (offtake score)</label>
      <div class="grad"><span>20</span><i></i><span>80+</span></div>
      <div class="row-btns"><button class="chip" id="opp-recalc">Recompute for this view</button></div>
      <label class="sw"><input type="checkbox" data-vis="_rings" ${app.visible._rings !== false ? 'checked' : ''}><span></span>Distance rings</label>
      <div class="row-btns"><button class="chip" id="rings-clear">Clear my rings</button></div>
    </section>
    ${Object.entries(groups).map(([g, ids]) => `<section><h4>${esc(g)}</h4>${ids.map(id => {
      const c = app.cfg[id], n = app.view[id]?.features.length ?? 0, N = app.raw[id]?.features.length ?? 0;
      const expandable = c.facets?.length || c.range || c.legend;
      return `<div class="lyr ${open.has(id) ? 'open' : ''}">
        <div class="lyr-row">
          <label class="lyr-main"><input type="checkbox" data-vis="${id}" ${app.visible[id] ? 'checked' : ''}><img src="${swatch(c)}" alt=""><span>${esc(c.label)}</span></label>
          <em>${n === N ? N : `${n}/${N}`}</em>
          ${c.user ? `<button class="icon-btn sm" title="Remove layer" data-rm="${id}">✕</button>` : ''}
          ${expandable ? `<button class="icon-btn sm chev" data-exp="${id}" title="Filters and legend">⌄</button>` : ''}
        </div>
        ${expandable && open.has(id) ? `<div class="lyr-body">${facetHTML(id, c)}</div>` : ''}
      </div>`;
    }).join('')}</section>`).join('')}
    <p class="hint">Data built ${esc(app.manifest?.built?.slice(0, 16).replace('T', ' ') || '')} UTC · Drag a CSV or GeoJSON onto the map to add a layer.</p>`;
}

export function initLayersPanel() {
  const el = $('#layers-body');
  $('#btn-layers').onclick = () => toggleLayers();
  $('#layers-close').onclick = () => toggleLayers(false);
  el.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.vis) {
      setVisible(t.dataset.vis, t.checked);
      if (t.dataset.vis === '_opp' && t.checked) computeOpportunity();
    } else if (t.id === 't-3d') setTerrain(t.checked);
    else if (t.dataset.facet) {
      const [id, field] = t.dataset.facet.split('|');
      const boxes = $$(`[data-facet="${CSS.escape(t.dataset.facet)}"]`, el);
      const on = boxes.filter(b => b.checked).map(b => b.value);
      app.facets[id] ||= {};
      if (on.length === boxes.length) delete app.facets[id][field]; else app.facets[id][field] = new Set(on);
      applyFilters(id); refreshLayersPanel();
    }
  });
  el.addEventListener('input', e => {
    const t = e.target; if (!t.dataset.range) return;
    app.range[t.dataset.range] = +t.value; $(`[data-rv="${t.dataset.range}"]`).textContent = t.value; applyFilters(t.dataset.range);
  });
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if(b.id==='reset-all-filters'){cancelOpportunity();resetPortalView();refreshLayersPanel();}
    else if (b.dataset.bm) { setBasemap(b.dataset.bm); refreshLayersPanel(); }
    else if (b.dataset.exp) { open.has(b.dataset.exp) ? open.delete(b.dataset.exp) : open.add(b.dataset.exp); refreshLayersPanel(); }
    else if (b.dataset.rm) { if (confirm('Remove this imported layer?')) { removeUserLayer(b.dataset.rm); refreshLayersPanel(); } }
    else if (b.dataset.all || b.dataset.none) {
      const [id, field] = (b.dataset.all || b.dataset.none).split('|');
      app.facets[id] ||= {};
      if (b.dataset.all) delete app.facets[id][field]; else app.facets[id][field] = new Set();
      applyFilters(id); refreshLayersPanel();
    } else if (b.id === 'opp-recalc') { if (!app.visible._opp) setVisible('_opp', true); computeOpportunity(); refreshLayersPanel(); }
    else if (b.id === 'rings-clear') clearRings();
  });
  document.addEventListener('data-changed', refreshLayersPanel);
  document.addEventListener('basemap', refreshLayersPanel);
  refreshLayersPanel();
}

export function toggleLayers(on) {
  const el = $('#layers'); const v = on ?? !el.classList.contains('open');
  el.classList.toggle('open', v); $('#btn-layers').classList.toggle('active', v);
}
