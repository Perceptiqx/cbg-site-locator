import { app, $, esc, toast } from './app.js';
import {
  FOCUS_MASTERS,
  MAP_GROUPS,
  MAP_PRESETS,
  focusMasterState,
  getFocusPrefs,
  groupCount,
  groupState,
  setFocusPrefs,
  toggleFocusMaster,
} from './product-state.js';
import { setVisible, applyFilters } from './mapcore.js';
import { refreshLayersPanel } from './layers-panel.js';
import { closePanel } from './panel.js';
import { showCompare } from './tools.js';

function layerChip(group, state, count) {
  return `<button type="button" class="map-chip map-chip--${state}" data-map-group="${group.id}" style="--chip:${group.color}" title="${esc(group.note)}" aria-pressed="${state === 'mixed' ? 'mixed' : state === 'on'}">
    <span class="map-chip__swatch" aria-hidden="true"></span>
    <span class="map-chip__label">${group.label}</span>
    <span class="map-chip__count">${count.toLocaleString('en-IN')}</span>
  </button>`;
}

function focusChip(master, state) {
  return `<button type="button" class="map-chip map-chip--focus map-chip--${state}" data-focus-master="${master.id}" style="--chip:${master.color}" title="${esc(master.note)}" aria-pressed="${state === 'on'}">
    <span class="map-chip__swatch" aria-hidden="true"></span>
    <span class="map-chip__label">${master.label}</span>
  </button>`;
}

function presetChip(preset) {
  return `<button type="button" class="map-chip map-chip--preset" data-map-preset="${preset.id}" title="${esc(preset.note)}">
    <span class="map-chip__label">${preset.label}</span>
  </button>`;
}

export function initProduct() {
  const toggle = (group, on) => {
    for (const id of group.layers) {
      if (!app.cfg[id]) continue;
      if (on) {
        delete app.facets[id];
        delete app.range[id];
        applyFilters(id);
      }
      setVisible(id, on);
    }
    refreshLayersPanel();
    render();
  };

  const applyPreset = (id) => {
    const preset = MAP_PRESETS.find(p => p.id === id);
    if (!preset) return;
    for (const [gid, on] of Object.entries(preset.layers || {})) {
      const group = MAP_GROUPS.find(g => g.id === gid);
      if (group) toggle(group, !!on);
    }
    setFocusPrefs({ ...getFocusPrefs(), ...(preset.focus || {}) });
    document.body.classList.add('exploring');
    toast(`Map preset: ${preset.label}`);
    render();
  };

  const render = () => {
    const prefs = getFocusPrefs();
    const layerChips = MAP_GROUPS.map(g => layerChip(g, groupState(g, app.visible), groupCount(g, app.raw))).join('');
    const focusChips = FOCUS_MASTERS.map(m => focusChip(m, focusMasterState(m.id, prefs))).join('');
    const presets = MAP_PRESETS.map(presetChip).join('');
    $('#map-toggles').innerHTML = `
      <div class="map-chip-row" role="group" aria-label="Map themes">${layerChips}</div>
      <div class="map-chip-row map-chip-row--focus" role="group" aria-label="Analysis overlays">${focusChips}</div>
      <div class="map-chip-row map-chip-row--presets" role="group" aria-label="Map presets">${presets}</div>`;
    $('#map-counts').innerHTML = [['ipsv', 'Injection / valve points'], ['cng', 'Mapped gas stations'], ['plants', 'Registered plants']]
      .map(([id, label]) => `<div><strong>${(app.raw[id]?.features.length || 0).toLocaleString('en-IN')}</strong><span>${label}</span></div>`).join('');
    const groups = MAP_GROUPS.filter(g => groupState(g, app.visible) !== 'off');
    const focusOn = FOCUS_MASTERS.filter(m => focusMasterState(m.id, prefs) === 'on');
    $('#map-layer-status').textContent = groups.length
      ? `${groups.length} map theme${groups.length === 1 ? '' : 's'} · ${focusOn.length} analysis overlay${focusOn.length === 1 ? '' : 's'}`
      : 'Map ready';
    $('#layer-badge').textContent = groups.length || '';
    $('#map-legend').innerHTML = groups.length
      ? groups.map(g => `<span><i style="--swatch:${g.color}"></i>${g.label}</span>`).join('')
      : 'Click any spot to analyse a site. Layers are optional.';
  };

  $('#map-toggles').addEventListener('click', e => {
    const preset = e.target.closest('[data-map-preset]');
    if (preset) {
      applyPreset(preset.dataset.mapPreset);
      return;
    }
    const focus = e.target.closest('[data-focus-master]');
    if (focus) {
      const id = focus.dataset.focusMaster;
      toggleFocusMaster(id, focusMasterState(id) !== 'on');
      render();
      return;
    }
    const btn = e.target.closest('[data-map-group]');
    if (!btn) return;
    const g = MAP_GROUPS.find(x => x.id === btn.dataset.mapGroup);
    if (g) toggle(g, groupState(g, app.visible) !== 'on');
  });

  $('#btn-show-network').onclick = () => {
    applyPreset('injection');
  };
  $('#btn-clear-layers').onclick = () => {
    for (const g of MAP_GROUPS) toggle(g, false);
    setFocusPrefs({ land: false, water: false, power: false, livestock: false, focusIndustry: false });
    render();
  };
  $('#btn-start-search').onclick = () => { $('#q').focus(); };
  $('#btn-explore-map').onclick = () => document.body.classList.add('exploring');
  $('#btn-layers').addEventListener('click', () => { $('#quick-layers').open = false; });
  document.addEventListener('click', e => {
    if (!e.target.closest('.header-menu')) document.querySelectorAll('.header-menu').forEach(d => { d.open = false; });
  });
  $('#quick-tools').querySelector('.toolbar').addEventListener('click', () => { $('#quick-tools').open = false; });
  $('#btn-home').onclick = () => { closePanel(); document.body.classList.remove('exploring'); };
  $('#btn-shortlist').onclick = showCompare;
  $('#btn-product-help').onclick = () => $('#btn-help').click();
  document.addEventListener('data-changed', render);
  document.addEventListener('change', e => { if (e.target.closest('#layers')) render(); });
  document.addEventListener('map-visibility', render);
  document.addEventListener('focus-prefs-changed', render);
  render();
}
