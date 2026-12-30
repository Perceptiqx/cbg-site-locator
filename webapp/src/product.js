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
import { refreshLayersPanel, toggleLayers } from './layers-api.js';
import { closePanel } from './panel.js';

function analysing() {
  return !!document.getElementById('panel')?.classList.contains('open');
}

function themeRow(group, state, count) {
  const on = state === 'on' || state === 'mixed';
  return `<button type="button" class="layer-switch layer-switch--${state}" data-map-group="${group.id}" style="--chip:${group.color}" title="${esc(group.note)}" aria-pressed="${on}" aria-label="${group.label}, ${on ? 'shown' : 'hidden'}">
    <span class="layer-switch__dot" aria-hidden="true"></span>
    <span class="layer-switch__label">${group.label}${state === 'mixed' ? ' <em>partial</em>' : ''}</span>
    <span class="layer-switch__count">${count.toLocaleString('en-IN')}</span>
    <span class="layer-switch__state">${on ? 'On' : 'Off'}</span>
  </button>`;
}

function focusRow(master, state) {
  const on = state === 'on';
  const live = analysing();
  return `<button type="button" class="layer-switch layer-switch--focus layer-switch--${state}${live ? '' : ' layer-switch--dormant'}" data-focus-master="${master.id}" style="--chip:${master.color}" title="${esc(master.note)}${live ? '' : ' · Opens with a site pin'}" aria-pressed="${on}">
    <span class="layer-switch__dot" aria-hidden="true"></span>
    <span class="layer-switch__label">${master.label}</span>
    <span class="layer-switch__state">${on ? 'On' : 'Off'}</span>
  </button>`;
}

function presetBtn(preset) {
  return `<button type="button" class="map-preset-btn" data-map-preset="${preset.id}" title="${esc(preset.note)}">${esc(preset.label)}</button>`;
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
      setVisible(id, !!on);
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
    toast(`Map: ${preset.label}`);
    render();
  };

  const render = () => {
    const prefs = getFocusPrefs();
    const live = analysing();
    const themes = MAP_GROUPS.map(g => themeRow(g, groupState(g, app.visible), groupCount(g, app.raw))).join('');
    const focus = FOCUS_MASTERS.map(m => focusRow(m, focusMasterState(m.id, prefs))).join('');
    const presets = MAP_PRESETS.map(presetBtn).join('');
    $('#map-toggles').innerHTML = `
      <div class="layer-menu-block">
        <div class="layer-menu-h">Map themes <small>permanent layers</small></div>
        <div class="layer-switch-list" role="group" aria-label="Map themes">${themes}</div>
      </div>
      <div class="layer-menu-block">
        <div class="layer-menu-h">Presets</div>
        <div class="map-preset-row">${presets}</div>
      </div>
      <div class="layer-menu-block">
        <div class="layer-menu-h">Around a pin <small>${live ? 'active on open site' : 'need an open site'}</small></div>
        <div class="layer-switch-list" role="group" aria-label="Analysis overlays">${focus}</div>
        ${live ? '' : '<p class="layer-menu-note">Land, wells, power and livestock only draw after you analyse a pin.</p>'}
      </div>`;
    $('#map-counts').innerHTML = [['ipsv', 'Injection / valve points'], ['cng', 'Mapped gas stations'], ['plants', 'Registered plants']]
      .map(([id, label]) => `<div><strong>${(app.raw[id]?.features.length || 0).toLocaleString('en-IN')}</strong><span>${label}</span></div>`).join('');
    const groupsOn = MAP_GROUPS.filter(g => groupState(g, app.visible) !== 'off');
    $('#map-layer-status').textContent = groupsOn.length
      ? `${groupsOn.length} theme${groupsOn.length === 1 ? '' : 's'} on`
      : 'Map ready · layers off';
    $('#layer-badge').textContent = groupsOn.length || '';
    $('#map-legend').innerHTML = groupsOn.length
      ? groupsOn.map(g => `<span><i style="--swatch:${g.color}"></i>${g.label}</span>`).join('')
      : 'Click any spot to analyse a site. Layers are optional.';
  };

  $('#map-toggles').addEventListener('click', e => {
    const preset = e.target.closest('[data-map-preset]');
    if (preset) {
      e.preventDefault();
      applyPreset(preset.dataset.mapPreset);
      return;
    }
    const focus = e.target.closest('[data-focus-master]');
    if (focus) {
      e.preventDefault();
      const id = focus.dataset.focusMaster;
      const next = focusMasterState(id) !== 'on';
      toggleFocusMaster(id, next);
      if (!analysing()) toast(next ? `${FOCUS_MASTERS.find(m => m.id === id)?.label || 'Overlay'} will show when you analyse a pin` : 'Overlay preference saved');
      render();
      return;
    }
    const btn = e.target.closest('[data-map-group]');
    if (!btn) return;
    e.preventDefault();
    const g = MAP_GROUPS.find(x => x.id === btn.dataset.mapGroup);
    if (!g) return;
    const turningOn = groupState(g, app.visible) !== 'on';
    toggle(g, turningOn);
    document.body.classList.add('exploring');
  });

  $('#btn-show-network').onclick = () => applyPreset('injection');
  $('#btn-clear-layers').onclick = () => {
    for (const g of MAP_GROUPS) toggle(g, false);
    setFocusPrefs({ land: false, water: false, power: false, livestock: false, focusIndustry: false });
    toast('All map themes cleared');
    render();
  };
  $('#btn-explore-map').onclick = () => {
    document.body.classList.add('exploring');
    const welcome = document.getElementById('welcome');
    if (welcome) welcome.hidden = true;
    document.dispatchEvent(new CustomEvent('explore-started'));
    void import('./feasibility.js');
  };
  $('#btn-start-search').onclick = () => { $('#q').focus(); void import('./feasibility.js'); };
  // #btn-layers is owned by layers-panel (opens the full drawer). Do not double-bind here.
  // Keep Map layers menu and site panel from fighting for the map.
  document.addEventListener('click', e => {
    if (!e.target.closest('.header-menu')) document.querySelectorAll('.header-menu').forEach(d => { d.open = false; });
  });
  $('#quick-tools').querySelector('.toolbar').addEventListener('click', () => { $('#quick-tools').open = false; });
  $('#btn-home').onclick = () => { closePanel(); toggleLayers(false); document.body.classList.remove('exploring'); };
  $('#btn-shortlist').onclick = () => import('./tools.js').then(m => m.showCompare());
  $('#btn-product-help').onclick = () => $('#btn-help').click();
  document.addEventListener('data-changed', render);
  document.addEventListener('change', e => { if (e.target.closest('#layers')) render(); });
  document.addEventListener('map-visibility', render);
  document.addEventListener('focus-prefs-changed', render);
  document.addEventListener('analysis-opened', (e) => {
    // Same-site remounts keep an open layers drawer so a basemap click is not stranded.
    if (!e.detail?.remount) {
      $('#quick-layers').open = false;
      toggleLayers(false);
    }
    render();
  });
  document.addEventListener('analysis-closed', render);
  render();
}
