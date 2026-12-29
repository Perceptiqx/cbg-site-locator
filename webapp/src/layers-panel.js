// Right-hand drawer: base maps, 3D, analysis overlays, layer toggles, filters, legends.
import { app, $, $$, esc, toast, copy } from './app.js';
import { BASEMAPS } from './config/basemaps.js';
import { iconURL } from './lib/icons.js';
import { setVisible, applyFilters, setBasemap, setTerrain, setOpportunity, clearRings, flyToFeature } from './mapcore.js';
import { setNapierShowExcluded, setNapierLandVisible } from './napier-map.js';
import { setNapierSiteToggle, applyNapierLandVisibility, getNapierSiteToggle } from './napier-visibility.js';
import { scoreGrid } from './analysis.js';
import { removeUserLayer } from './user-layers.js';
import {
  FOCUS_MASTERS,
  MAP_GROUPS,
  MAP_PRESETS,
  focusMasterState,
  getFocusPrefs,
  groupState,
  setFocusPrefs,
  toggleFocusMaster,
} from './product-state.js';
import { currentAtlasUrl } from './map-url-state.js';
import { openCustomise, markCustomiseOverride } from './map-tab-presets.js';

const open = new Set(); // expanded layer rows
let tableMode = false;

/** UI 9.4 layer panel groups. */
const PANEL_GROUPS = [
  { id: 'Gas', match: g => /gas|city gas|cgd|pipeline|injection|cng|cgs|mother|infra/i.test(g) },
  { id: 'Power', match: g => /power|substation/i.test(g) },
  { id: 'Water', match: g => /water|flood|gw/i.test(g) },
  { id: 'Land', match: g => /land|feasibility|napier|kvk|crop/i.test(g) },
  { id: 'Competition', match: g => /cbg plant|plant|industry|source/i.test(g) },
  { id: 'Admin', match: g => /my sites|admin|boundary/i.test(g) },
];

function panelGroupFor(groupName) {
  return PANEL_GROUPS.find(p => p.match(groupName))?.id || 'Admin';
}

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

function presetsHTML() {
  return `<section class="map-presets-drawer"><h4>Map presets</h4><div class="map-presets">${MAP_PRESETS.map(p => `
    <button type="button" class="map-preset-card" data-map-preset="${p.id}">
      <strong>${esc(p.label)}</strong>
      <span>${esc(p.note)}</span>
    </button>`).join('')}</div></section>`;
}

function focusOverlaysHTML() {
  const prefs = getFocusPrefs();
  const live = !!document.getElementById('panel')?.classList.contains('open');
  return `<section><h4>Around an open pin</h4>
    <p class="hint">${live ? 'These overlays draw inside the analysis radius of the open site.' : 'Open a site first. These do not change the permanent map themes above.'}</p>
    ${FOCUS_MASTERS.map(m => {
      const on = focusMasterState(m.id, prefs) === 'on';
      return `<label class="sw"><input type="checkbox" data-focus-master="${m.id}" ${on ? 'checked' : ''}><span></span>${esc(m.label)} <small>${esc(m.note)}</small></label>`;
    }).join('')}
  </section>`;
}

function themeMastersHTML() {
  return `<section><h4>Theme masters</h4>
    <p class="hint">One switch per theme. Nested checkboxes below remain the fine filters.</p>
    <div class="map-theme-masters">${MAP_GROUPS.map(g => {
      const state = groupState(g, app.visible);
      return `<button type="button" class="map-theme-master map-theme-master--${state}" data-map-group="${g.id}" style="--chip:${g.color}" title="${esc(g.note)}">
        <i aria-hidden="true"></i><span>${esc(g.label)}</span>
      </button>`;
    }).join('')}</div>
  </section>`;
}

export function refreshLayersPanel() {
  const el = $('#layers-body'); if (!el) return;
  const groups = {};
  for (const id of app.order) {
    const bucket = panelGroupFor(app.cfg[id].group);
    (groups[bucket] ||= []).push(id);
  }
  const tableRows = app.order.map(id => {
    const c = app.cfg[id], n = app.view[id]?.features.length ?? 0, N = app.raw[id]?.features.length ?? 0;
    return `<tr data-table-layer="${id}"><td><button type="button" class="linkish" data-zoom-layer="${id}">${esc(c.label)}</button></td><td>${panelGroupFor(c.group)}</td><td>${n === N ? N : `${n}/${N}`}</td><td>${app.visible[id] ? 'On' : 'Off'}</td></tr>`;
  }).join('');
  el.innerHTML = `
    <section><button class="chip" id="reset-all-filters">Reset filters and selection</button></section>
    <div class="layers-table-tools">
      <button type="button" class="chip${tableMode ? ' on' : ''}" id="btn-layers-table" aria-pressed="${tableMode}">Table</button>
      <button type="button" class="chip" id="btn-share-link">Share link</button>
    </div>
    ${tableMode ? `<section><h4>Layers table</h4><div class="tbl-wrap"><table class="layers-table"><thead><tr><th>Layer</th><th>Group</th><th>Count</th><th>State</th></tr></thead><tbody>${tableRows}</tbody></table></div></section>` : ''}
    ${presetsHTML()}
    ${themeMastersHTML()}
    ${focusOverlaysHTML()}
    <section><h4>Base map</h4>
      <div class="bm-grid">${BASEMAPS.map(b => `<button class="bm ${app.basemap === b.id ? 'on' : ''}" data-bm="${b.id}"><i style="background:${b.thumb}"></i>${esc(b.label)}</button>`).join('')}</div>
      <label class="sw"><input type="checkbox" id="t-3d" ${app.terrain ? 'checked' : ''}><span></span>3D terrain and hillshade</label>
      <label class="sw"><input type="checkbox" data-vis="_states" ${app.visible._states !== false ? 'checked' : ''}><span></span>State boundaries</label>
    </section>
    <section><h4>Analysis</h4>
      <label class="sw"><input type="checkbox" data-vis="_opp" ${app.visible._opp ? 'checked' : ''}><span></span>Opportunity surface (offtake score)</label>
      <div class="grad"><span>20</span><i></i><span>80+</span></div>
      <div class="row-btns"><button class="chip" id="opp-recalc">Recompute for this view</button></div>
      <label class="sw"><input type="checkbox" data-vis="_rings" ${app.visible._rings !== false ? 'checked' : ''}><span></span>Distance rings (10 / 25 km)</label>
      <div class="row-btns"><button class="chip" id="rings-clear">Clear my rings</button></div>
      <label class="sw"><input type="checkbox" data-vis="_napierLand" ${getNapierSiteToggle() ? 'checked' : ''}><span></span>Napier land</label>
      <label class="sw"><input type="checkbox" data-vis="_napierZone" ${app.visible._napierZone !== false ? 'checked' : ''}><span></span>Procurement zone outline</label>
      <label class="sw"><input type="checkbox" id="napier-show-excluded" ${app.napierShowExcluded ? 'checked' : ''} ${getNapierSiteToggle() ? '' : 'disabled'}><span></span>Show excluded (red / grey)</label>
      <div class="grad napier-grad"><span style="color:#34a853">green</span><span style="color:#f9ab00">amber</span>${app.napierShowExcluded ? '<span style="color:#ea4335">red</span><span style="color:#9aa0a6">grey</span>' : ''}</div>
      <p class="hint">Napier land: smooth fill below zoom 12; H3 cells from zoom 12. Red/grey only with Show excluded.</p>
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

let layersPanelReady = false;
export function initLayersPanel() {
  if (layersPanelReady) return;
  layersPanelReady = true;
  const el = $('#layers-body');
  $('#btn-layers').onclick = () => {
    const ql = document.getElementById('quick-layers'); if (ql) ql.open = false;
    toggleLayers(true);
  };
  $('#layers-close').onclick = () => toggleLayers(false);
  const applyTheme = (id, force) => {
    const group = MAP_GROUPS.find(g => g.id === id);
    if (!group) return;
    const next = force ?? groupState(group, app.visible) !== 'on';
    for (const layerId of group.layers) {
      if (!app.cfg[layerId]) continue;
      if (next) {
        delete app.facets[layerId];
        delete app.range[layerId];
        applyFilters(layerId);
      }
      setVisible(layerId, next);
    }
    refreshLayersPanel();
    document.dispatchEvent(new CustomEvent('map-visibility'));
  };

  const applyPreset = (id) => {
    const preset = MAP_PRESETS.find(p => p.id === id);
    if (!preset) return;
    for (const [gid, on] of Object.entries(preset.layers || {})) applyTheme(gid, !!on);
    setFocusPrefs({ ...getFocusPrefs(), ...(preset.focus || {}) });
    toast(`Map preset: ${preset.label}`);
    refreshLayersPanel();
  };

  // display:none checkboxes sometimes skip native label toggle on mobile Chromium —
  // force the flip when the click did not change the input.
  el.addEventListener('click', e => {
    const lab = e.target.closest?.('label.sw');
    if (!lab || !el.contains(lab)) return;
    const input = lab.querySelector('input[type="checkbox"]');
    if (!input || input.disabled) return;
    if (e.target === input) return;
    const before = input.checked;
    requestAnimationFrame(() => {
      if (input.checked !== before) return;
      input.checked = !before;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });

  el.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.focusMaster) {
      toggleFocusMaster(t.dataset.focusMaster, t.checked);
      refreshLayersPanel();
      return;
    }
    if (t.id === 'napier-show-excluded') {
      setNapierShowExcluded(t.checked);
      refreshLayersPanel();
      return;
    }
    if (t.dataset.vis) {
      if (t.dataset.vis === '_napierLand') {
        setNapierSiteToggle(t.checked);
        applyNapierLandVisibility((desired) => setNapierLandVisible(desired));
        markCustomiseOverride();
        refreshLayersPanel();
        document.dispatchEvent(new CustomEvent('map-visibility'));
        return;
      }
      setVisible(t.dataset.vis, t.checked);
      markCustomiseOverride();
      if (t.dataset.vis === '_opp' && t.checked) computeOpportunity();
      document.dispatchEvent(new CustomEvent('map-visibility'));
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
    if (b.id === 'btn-layers-table') { tableMode = !tableMode; refreshLayersPanel(); return; }
    if (b.id === 'btn-share-link') {
      const url = currentAtlasUrl();
      copy(url);
      toast('Share link copied');
      return;
    }
    if (b.dataset.zoomLayer) {
      const f = app.view[b.dataset.zoomLayer]?.features?.[0] || app.raw[b.dataset.zoomLayer]?.features?.[0];
      if (f) flyToFeature(f);
      return;
    }
    if (b.dataset.mapPreset) applyPreset(b.dataset.mapPreset);
    else if (b.dataset.mapGroup) { markCustomiseOverride(); applyTheme(b.dataset.mapGroup); }
    else if (b.id === 'reset-all-filters') { cancelOpportunity(); import('./tools.js').then(m => { m.resetPortalView(); refreshLayersPanel(); }); }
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
  document.addEventListener('map-customise', () => { openCustomise(); toggleLayers(true); });
  document.addEventListener('data-changed', refreshLayersPanel);
  document.addEventListener('basemap', refreshLayersPanel);
  document.addEventListener('focus-prefs-changed', refreshLayersPanel);
  refreshLayersPanel();
}

export function toggleLayers(on) {
  const el = $('#layers'); const v = on ?? !el.classList.contains('open');
  el.classList.toggle('open', v); $('#btn-layers')?.classList.toggle('active', v);
  if (v) {
    const ql = document.getElementById('quick-layers'); if (ql) ql.open = false;
    // Full filter drawer owns the right edge; keep site panel but do not stack the quick menu too.
    document.body.classList.add('layers-open');
  } else {
    document.body.classList.remove('layers-open');
  }
}
