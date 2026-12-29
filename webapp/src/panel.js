/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
// Left-hand place card: feature details, site analysis, cluster membership.
import maplibregl from 'maplibre-gl';
import { app, $, esc, copy, gdir, gmaps, gstreet, toast } from './app.js';
import { analyse, WEIGHTS, LIMITS, scoreColor } from './analysis.js';
import { iconURL } from './lib/icons.js';
import { km, fmtKm, fmtLL, bearing, compass } from './lib/geo.js';
import { setSelection, clearSelection, lineTo, areaAround, flyToFeature, addRing } from './mapcore.js';
import { CLUSTER_RADIUS_KM, PLANT_STATUS_COLORS } from './config/layers.js';
import { addUserSite, removeUserSite, renameUserSite } from './saved-sites.js';
import { resetFocus } from './site-focus-state.js';
import {jumpToAnalysis} from './panel-navigation.js';
import { closeInspect } from './site-inspect.js';
import { openSheet } from './ui/responsive-shell.js';
import { store } from './lib/store.js';
import { onPinDragEnd, clearGhostPin, getGhostPin, placeGhostPin, initPinCompare } from './pin-compare.js';
import { enterSiteMode, exitSiteMode, syncMapPadding } from './map-modes.js';
import { coverageRejectReason } from './lib/aptg-coverage.js';
import { selectFromPanelRow, clearMapSelection } from './map-selection.js';

async function mountFeasibilityLazy(el, pt, opts) {
  if (!el) return;
  // Same-site remounts keep the painted shell until the analysis chunk is ready,
  // so a phone sheet raise and an in-flight map click still see the open site.
  const keepShell = !!el.querySelector('.m88-shell, .m88-peek');
  // Paint the checking shell before the analysis chunk loads. Saved-site opens
  // analysis directly, and entry paths look for this shell as soon as the panel opens.
  if (!keepShell) {
    el.innerHTML = '<div class="m88-shell"><div class="m88-peek" data-feature="shell-peek" role="button" tabindex="0" aria-label="Expand analysis sheet"><div class="m88-peek-copy"><div class="m88-peek-verdict">Checking live sources…</div><span class="m88-peek-score m88-num">—<small>/100</small></span></div></div></div>';
  }
  const { mountFeasibility } = await import('./feasibility.js');
  if (!el.isConnected) return;
  if (keepShell) el._dispose?.();
  mountFeasibility(el, pt, opts);
}

let pin = null;
let lastPinScore = null;
let pinDragClickUntil = 0;

/** True while a drop-pin drag (or the click that follows mouseup) should not leave analysis. */
export function pinDragSuppressesMapClick() {
  return Date.now() < pinDragClickUntil;
}

function armPinDragClickGuard(ms = 700) {
  pinDragClickUntil = Date.now() + ms;
}
const FLOAT_RADII = [10, 15, 20, 25, 30, 40, 50];
const PANEL_EXPAND_KEY = 'panelExpanded';
const panel = () => $('#panel');
const body = () => $('#panel-body');
const siteFloat = () => document.getElementById('site-float');

/** Normal open is always 420 px. Expanded (60% vw) only after the user clicks expand — never restore from store. */
function preferredExpanded() {
  return false;
}
function syncPanelActionLabels() {
  const p = panel();
  const expanded = p.classList.contains('expanded');
  const minimized = p.classList.contains('minimized');
  const expand = document.getElementById('panel-expand');
  const minify = document.getElementById('panel-minimize');
  if (expand) {
    expand.setAttribute('aria-expanded', String(expanded));
    // Label = action the control will perform next.
    const next = expanded ? 'Collapse panel to 420 px' : 'Expand panel to 60% of the viewport';
    expand.setAttribute('aria-label', next);
    expand.title = next;
    expand.textContent = expanded ? '⤡' : '⤢';
  }
  if (minify) {
    const next = minimized ? 'Restore analysis panel' : 'Minimize panel to the map bar';
    minify.setAttribute('aria-label', next);
    minify.title = next;
  }
}
function setExpanded(on) {
  panel().classList.toggle('expanded', !!on);
  syncPanelActionLabels();
}

function siteTitle() {
  return panel().querySelector('.m88-place, .card-head h2')?.textContent?.trim() || 'Current site';
}

function syncSiteFloat(radiusKm) {
  const el = siteFloat(); if (!el) return;
  const fromDom = +el.querySelector('.seg button.on')?.dataset.floatRad;
  const activeR = Number.isFinite(+radiusKm) ? +radiusKm : (Number.isFinite(fromDom) ? fromDom : 15);
  el.innerHTML = `
    <button type="button" class="chip primary" data-float-restore>Restore analysis</button>
    <div class="site-float-meta"><b>${esc(siteTitle())}</b><small>Map workspace · site stays pinned</small></div>
    <div class="seg" title="Catchment radius">${FLOAT_RADII.map(x => `<button type="button" class="${x === activeR ? 'on' : ''}" data-float-rad="${x}">${x}</button>`).join('')}<label class="float-custom">Custom <input type="number" data-float-custom min="5" max="75" step="1" value="${activeR}" aria-label="Custom catchment radius km"></label></div>`;
}

export function minimizePanel() {
  if (!panel().classList.contains('open') || !document.getElementById('feas')) return;
  panel().classList.add('minimized');
  panel().classList.remove('expanded');
  syncPanelActionLabels();
  const float = siteFloat();
  if (float) {
    float.hidden = false;
    syncSiteFloat(document.getElementById('feas')?._scenario?.inputs.radius);
  }
  document.body.classList.add('site-map-workspace');
  document.dispatchEvent(new CustomEvent('analysis-minimized'));
}

export function restorePanel() {
  panel().classList.remove('minimized');
  syncPanelActionLabels();
  const float = siteFloat();
  if (float) float.hidden = true;
  document.body.classList.remove('site-map-workspace');
  document.dispatchEvent(new CustomEvent('analysis-restored'));
}

export function initPanel() {
  $('#panel-close').addEventListener('click', closePanel);
  body().addEventListener('click', onBodyClick);
  document.getElementById('panel-top').onclick=()=>jumpToAnalysis('overview');
  panel().querySelector('.panel-nav').addEventListener('click',e=>{const b=e.target.closest('[data-panel-jump]');if(!b)return;const detail={section:b.dataset.panelJump,tab:true};body().dispatchEvent(new CustomEvent('analysis-navigate',{bubbles:true,detail}));if(detail.restored)return;const view=body().querySelector('[data-analysis-view]:not([hidden])');const top=b.dataset.panelJump==='overview'?0:view?body().scrollTop+view.getBoundingClientRect().top-body().getBoundingClientRect().top-12:0;body().scrollTo({top:Math.max(0,top),behavior:'instant'});});
  panel().querySelector('.panel-nav').addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;const items=[...panel().querySelectorAll('.panel-nav button')],i=items.indexOf(e.target);if(i<0)return;e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?items.length-1:(i+(e.key==='ArrowRight'?1:-1)+items.length)%items.length;items[next].click();items[next].focus();});
  document.getElementById('panel-expand').onclick=()=>{
    panel().classList.remove('minimized');
    document.body.classList.remove('site-map-workspace');
    if (siteFloat()) siteFloat().hidden = true;
    const on = !panel().classList.contains('expanded');
    setExpanded(on);
    store.set(PANEL_EXPAND_KEY, on);
  };
  document.getElementById('panel-minimize')?.addEventListener('click', minimizePanel);
  siteFloat()?.addEventListener('click', e => {
    const b = e.target.closest('[data-float-restore],[data-float-rad]');
    if (b?.hasAttribute('data-float-restore')) { restorePanel(); return; }
    if (b?.dataset.floatRad) {
      const km = +b.dataset.floatRad;
      syncSiteFloat(km);
      document.dispatchEvent(new CustomEvent('catchment-radius', { detail: { km } }));
    }
  });
  siteFloat()?.addEventListener('change', e => {
    if (!e.target.hasAttribute('data-float-custom')) return;
    const km = Math.max(5, Math.min(75, Math.round(+e.target.value || 15)));
    e.target.value = km;
    syncSiteFloat(km);
    document.dispatchEvent(new CustomEvent('catchment-radius', { detail: { km } }));
  });
  document.addEventListener('analyse-point', e => {
    if (e.detail?.pt) showPoint(e.detail.pt, e.detail.title || null);
  });
  document.addEventListener('catchment-radius-sync', e => {
    if (panel().classList.contains('minimized')) syncSiteFloat(e.detail?.km);
  });
  // Do not remount while minimized — showPoint→open() would clear .minimized and yank the map workspace.
  const refreshOpen=()=>{
    if(!panel().classList.contains('open')||panel().classList.contains('minimized'))return;
    const s=app.selected;
    // Same pin: reload sources without reframing. A late public-data refresh
    // otherwise calls autoFrameSite and undoes a zoom or pan the user already set.
    if (s?.point) {
      showPoint(s.point, null, {
        keepPin: true,
        holdAssessment: app._lastScored || null,
        analysisBaseline: app._lastAnalysis || null,
        siteRefreshFailed: !!app.siteRefreshFailed,
      });
    }
    else if(s?.lid==='sites')showFeature('sites',app.raw.sites.features.find(f=>f.properties.id===s.f.properties.id)||s.f);
  };
  document.addEventListener('site-data-refresh',refreshOpen);
  document.addEventListener('scoring-model-changed',refreshOpen);
  initPinCompare(({ ghost, current }) => {
    if (!ghost || !current) return;
    showComparePins(ghost, current);
  });
  document.addEventListener('map-select-row', e => {
    const { lid, id } = e.detail || {};
    if (!lid || !id) return;
    selectFromPanelRow(lid, id);
    // Explore-rail / table row: open the feature card so Analyse is available.
    const f = app.raw?.[lid]?.features?.find(x => String(x.properties.id) === String(id)
      || String(x.properties.code) === String(id));
    if (f) showFeature(lid, f, { fly: true });
  });
  document.addEventListener('map-customise', () => {
    document.getElementById('btn-layers')?.click();
  });
}

function showComparePins(a, b) {
  toast(`Comparing ghost ${fmtLL(a)} with current ${fmtLL(b)}`);
  document.dispatchEvent(new CustomEvent('compare-pins', { detail: { a, b } }));
}

export function closePanel() {
  document.getElementById('feas')?._dispose?.();
  panel().classList.remove('open', 'expanded', 'minimized');
  document.body.classList.remove('site-map-workspace');
  const float = siteFloat(); if (float) float.hidden = true;
  closeInspect();
  document.dispatchEvent(new CustomEvent('analysis-closed'));
  clearSelection(); clearMapSelection(); resetFocus(); app.selected = null;
  clearGhostPin();
  pin?.remove(); pin = null;
  lastPinScore = null;
  syncMapPadding();
}

function dismissWelcomeForAnalysis() {
  const welcome = document.getElementById('welcome');
  if (welcome && !welcome.hidden) welcome.hidden = true;
  document.body.classList.add('exploring');
}

function open(html, { keepShell = false } = {}) {
  dismissWelcomeForAnalysis();
  const alreadyOpen = panel().classList.contains('open');
  const keepSnap = alreadyOpen ? (panel().dataset.sheetSnap || null) : null;
  const keepExpanded = alreadyOpen && panel().classList.contains('expanded');
  const keepMinimized = alreadyOpen && panel().classList.contains('minimized');
  const keepWidth = alreadyOpen
    ? (panel().style.getPropertyValue('--panel-w')
      || document.documentElement.style.getPropertyValue('--panel-w')
      || '')
    : '';
  // The header "Map layers" menu holds #btn-layers. A remount that closes that
  // menu hides the button the basemap path is about to click.
  const keepLayers = alreadyOpen && (
    !!document.getElementById('layers')?.classList.contains('open')
    || !!document.getElementById('quick-layers')?.open
  );
  const feas = document.getElementById('feas');
  // Only a same-pin remount may keep the live shell. A pin change (search,
  // Back/Forward, leave) must dispose the previous analysis immediately so it
  // cannot write the old site back into history.
  const keepFeas = keepShell && alreadyOpen && html === '<div id="feas"></div>' && !!feas;
  if (!keepFeas) {
    feas?._dispose?.();
    body().innerHTML = html; body().scrollTop = 0;
  }
  panel().classList.add('open');
  if (keepMinimized) panel().classList.add('minimized');
  else panel().classList.remove('minimized');
  document.body.classList.remove('site-map-workspace');
  // First open lands at ~420 px. Same-site remounts (live GA, pin-drag re-score)
  // must keep the expand/collapse the user already chose.
  if (!alreadyOpen) {
    document.documentElement.style.setProperty('--panel-w', '420px');
    panel().style.setProperty('--panel-w', '420px');
    setExpanded(preferredExpanded());
    store.set(PANEL_EXPAND_KEY, false);
  } else {
    if (keepWidth) {
      document.documentElement.style.setProperty('--panel-w', keepWidth);
      panel().style.setProperty('--panel-w', keepWidth);
    }
    setExpanded(keepExpanded);
  }
  const float = siteFloat(); if (float) float.hidden = true;
  if (!alreadyOpen) closeInspect();
  // A remount must not dismiss the layers drawer the user opened to change basemap.
  if (!keepLayers) {
    const ql = document.getElementById('quick-layers'); if (ql) ql.open = false;
    document.getElementById('layers')?.classList.remove('open');
    document.getElementById('btn-layers')?.classList.remove('active');
    document.body.classList.remove('layers-open');
  }
  document.dispatchEvent(new CustomEvent('analysis-opened', { detail: { remount: alreadyOpen } }));
  // First open lands at peek so the map stays visible. Re-open of the same
  // analysis (pin drag re-score) keeps the snap the user already raised.
  openSheet(panel(), { snap: keepSnap || 'peek' });
}

function dropPin(pt) {
  if (!pin) {
    const el = document.createElement('div'); el.className = 'drop-pin';
    el.style.touchAction = 'none';
    pin = new maplibregl.Marker({ element: el, anchor: 'bottom', draggable: true }).setLngLat(pt).addTo(app.map);
    let dragActive = false;
    let grabDX = 0;
    let grabDY = 0;
    const onWinMove = (ev) => {
      if (!dragActive || !app.map || !pin) return;
      const canvas = app.map.getCanvas();
      const rect = canvas.getBoundingClientRect();
      const ll = app.map.unproject([
        ev.clientX - rect.left - grabDX,
        ev.clientY - rect.top - grabDY,
      ]);
      pin.setLngLat(ll);
    };
    const onWinUp = () => commitDrag();
    const beginDrag = (ev) => {
      document.dispatchEvent(new CustomEvent('cancel-map-long-press'));
      if (!dragActive) {
        dragActive = true;
        armPinDragClickGuard(60_000);
        if (app.map && ev && Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY)) {
          const rect = app.map.getCanvas().getBoundingClientRect();
          const pos = app.map.project(pin.getLngLat());
          grabDX = (ev.clientX - rect.left) - pos.x;
          grabDY = (ev.clientY - rect.top) - pos.y;
        } else {
          grabDX = 0;
          grabDY = 0;
        }
        window.addEventListener('pointermove', onWinMove);
        window.addEventListener('pointerup', onWinUp);
        window.addEventListener('mouseup', onWinUp);
        app.map?.dragPan?.disable?.();
        const l = pin.getLngLat();
        placeGhostPin([l.lng, l.lat], lastPinScore);
      }
    };
    const commitDrag = () => {
      if (!dragActive) return;
      dragActive = false;
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinUp);
      window.removeEventListener('mouseup', onWinUp);
      app.map?.dragPan?.enable?.();
      armPinDragClickGuard(700);
      const prev = getGhostPin()?.pt;
      const prevScore = getGhostPin()?.score ?? lastPinScore;
      const l = pin.getLngLat();
      const next = [l.lng, l.lat];
      onPinDragEnd(next, {
        previousPt: prev,
        previousScore: prevScore,
        rescore: async (p) => {
          showPoint(p, null, { keepPin: true });
          // Score updates when feasibility finishes; chip refreshes via onScore.
          return { score: lastPinScore };
        },
      });
    };
    el.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      beginDrag(ev);
    });
    pin.on('dragstart', () => beginDrag());
    pin.on('dragend', commitDrag);
  } else pin.setLngLat(pt);
}

const iconFor = (lid, p) => {
  const c = app.cfg[lid];
  if (c?.render === 'icon') return iconURL(c.icon(p));
  if (c?.render === 'line') return iconURL({ shape: 'circle', color: c.color, glyph: '' });
  return iconURL({ shape: 'circle', color: c?.color || '#5f6368', glyph: '' });
};

const actions = (pt, extra = '') => `
  <div class="actions">
    <a class="act" href="${gdir(pt)}" target="_blank" rel="noopener"><span class="ai">➜</span>Directions</a>
    <button class="act" data-act="analyse" data-pt="${pt}"><span class="ai">◎</span>Analyse</button>
    <button class="act" data-act="copy" data-txt="${fmtLL(pt)}"><span class="ai">⧉</span>Copy</button>
    <a class="act" href="${gstreet(pt)}" target="_blank" rel="noopener"><span class="ai">👁</span>Street View</a>
    ${extra}
  </div>`;

function fieldRows(c, p) {
  return (c.fields || Object.keys(p).filter(k => !k.startsWith('_')).map(k => [k, k]))
    .map(([label, key, fmt]) => {
      let v = typeof key === 'function' ? key(p) : p[key];
      if (fmt) v = fmt(v);
      return v === '' || v == null ? '' : `<tr><th>${esc(label)}</th><td>${esc(v)}</td></tr>`;
    }).join('');
}

// ---------- feature card ----------
export function showFeature(lid, f, { fly = false } = {}) {
  const c = app.cfg[lid], p = f.properties;
  app.selected = { lid, f };
  pin?.remove(); pin = null;
  resetFocus();
  const isPoint = f.geometry.type === 'Point';
  const pt = isPoint ? f.geometry.coordinates : null;
  if (fly && lid === 'ipsv') {
    const ring = areaAround(pt).geometry.coordinates[0];
    const lons = ring.map(c => c[0]), lats = ring.map(c => c[1]);
    app.map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: { top: 60, bottom: 40, left: window.innerWidth > 720 ? 440 : 20, right: 40 } });
  } else if (fly) flyToFeature(f);

  let extra = '', sel = { point: pt };
  if (lid === 'ipsv') {
    const links = app.links.features.filter(l => l.properties.cluster === p.code);
    sel = { point: pt, area: areaAround(pt), linksFilter: ['==', ['get', 'cluster'], p.code] };
    extra = clusterPlants(p, links);
  } else if (lid === 'plants') {
    const links = app.links.features.filter(l => l.properties.plant === p.id);
    const tap = app.raw.ipsv.features.find(x => x.properties.code === p.nearest_tapoff_code);
    sel = { point: pt, linksFilter: ['==', ['get', 'plant'], p.id], lines: tap ? [lineTo(pt, tap.geometry.coordinates, '#0b8043')] : [] };
    extra = plantClusters(links);
  }

  const sub = [p.operator, p.district, p.state].filter(Boolean).join(' · ');
  const siteTools = lid === 'sites' && p.user ? `
    <div class="row-btns"><button class="chip" data-act="rename-site" data-id="${esc(p.id)}">Rename</button>
    <button class="chip danger" data-act="remove-site" data-id="${esc(p.id)}">Remove site</button></div>` : '';
  if (pt && lid === 'sites') {
    open(`<div id="feas"></div><table class="fields">${fieldRows(c,p)}</table>`);
    const a = analyse(pt, p.ga_code);
    const reanalyse = (code, how,place,excludePlantId) => { const b = analyse(pt, code, how,excludePlantId); return { analysis: b, offtakeHTML: analysisHTML(b, sel) }; };
    mountFeasibilityLazy(document.getElementById('feas'), pt, { analysis: a, offtakeHTML: analysisHTML(a, sel), reanalyse, siteId:p.user?p.id:null, title:p.name, siteTools, saveSite, liveSnapshots:p.liveSnapshots });
    return;
  }
  open(`
    <div class="card-head">
      <img class="card-icon" src="${iconFor(lid, p)}" alt="">
      <div><h2>${esc(p.label && lid === 'sites' ? p.name : p.name || p.label || c.label)}</h2>
      <div class="kind">${esc(c.kind || c.label)}${p.status ? ` · <span class="status">${esc(p.status)}</span>` : ''}</div>
      ${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>
    </div>
    ${pt ? actions(pt) : ''}
    ${pt ? `<div class="coord" data-act="copy" data-txt="${fmtLL(pt)}">📍 ${fmtLL(pt)}</div>` : ''}
    <table class="fields">${fieldRows(c, p)}</table>
    ${extra}
    ${pt && lid !== 'sites' ? `<button class="wide" data-act="analyse" data-pt="${pt}">◎ Run site analysis here</button>` : ''}
  `);
  setSelection(sel);
}

function clusterPlants(p, links) {
  const rows = links.map(l => ({ l, f: app.raw.plants.features.find(x => x.properties.id === l.properties.plant) }))
    .filter(x => x.f).sort((a, b) => a.l.properties.km - b.l.properties.km);
  const tpd = rows.reduce((s, x) => s + (x.f.properties.tpd || 0), 0);
  return `
    <h3>Registered plants within ${CLUSTER_RADIUS_KM} km <span class="muted">${rows.length} · ${tpd.toFixed(1)} TPD</span></h3>
    <p class="hint">Computed from public GOBARdhan coordinates. The portal's own cluster membership needs a login.</p>
    <div class="list">${rows.map(({ l, f }) => listItem('plants', f, `${f.properties.tpd ?? '?'} TPD · ${f.properties.status}`, l.properties.km)).join('') || '<p class="muted">None</p>'}</div>`;
}

function plantClusters(links) {
  const rows = links.map(l => ({ l, f: app.raw.ipsv.features.find(x => x.properties.code === l.properties.cluster) }))
    .filter(x => x.f).sort((a, b) => (b.f.properties.tapoff - a.f.properties.tapoff) || a.l.properties.km - b.l.properties.km);
  return `<h3>GAIL IP/SVs within ${CLUSTER_RADIUS_KM} km <span class="muted">${rows.length}</span></h3>
    <div class="list">${rows.map(({ l, f }) => listItem('ipsv', f, `${f.properties.tapoff ? 'Tap-off' : 'No tap-off'} · ${f.properties.network || ''}`, l.properties.km)).join('') || '<p class="muted">None</p>'}</div>`;
}

function listItem(lid, f, meta, d) {
  const id = f.properties.id;
  return `<button class="li map-sel-row" data-act="select" data-lid="${lid}" data-id="${esc(id)}" data-sel-key="${esc(lid)}:${esc(String(id))}">
    <img src="${iconFor(lid, f.properties)}" alt=""><span class="li-t"><b>${esc(f.properties.name)}</b><small>${esc(meta)}</small></span>
    ${d != null ? `<span class="li-d">${fmtKm(d)}</span>` : ''}</button>`;
}

// ---------- point analysis ----------
export function showPoint(pt, title, { keepPin = false, ga, holdAssessment = null, analysisBaseline = null, siteRefreshFailed = false } = {}) {
  const prev = app.selected?.point;
  const sameSite = !!(prev && Math.abs(+prev[0] - +pt[0]) < 1e-5 && Math.abs(+prev[1] - +pt[1]) < 1e-5);
  try { app.map?.stop(); } catch { /* cancel in-flight fly before site analysis */ }
  const outside = coverageRejectReason(pt[0], pt[1]);
  app.selected = { point: pt };
  if (!keepPin || !pin) dropPin(pt);
  if (outside) {
    try { exitSiteMode(); } catch { /* */ }
    open('<div id="feas"></div>', { keepShell: sameSite });
    mountFeasibilityLazy(document.getElementById('feas'), pt, { title });
    syncMapPadding();
    return;
  }
  const a = analyse(pt, ga);
  app._lastAnalysis = a;
  open('<div id="feas"></div>', { keepShell: sameSite });
  enterSiteMode(pt, { analysis: a, frame: !keepPin });
  const reanalyse = (code, how, place,excludePlantId) => {
    const b = analyse(pt, code, how,excludePlantId);
    app._lastAnalysis = b;
    return { analysis: b, offtakeHTML: analysisHTML(b) };
  };
  mountFeasibilityLazy(document.getElementById('feas'), pt, {
    analysis: a,
    offtakeHTML: analysisHTML(a),
    reanalyse,
    title,
    saveSite,
    onScore: (score) => { lastPinScore = score; },
    holdAssessment,
    analysisBaseline,
    siteRefreshFailed: siteRefreshFailed || !!app.siteRefreshFailed,
  });
  syncMapPadding();
}

function saveSite(pt) {
  const name = prompt('Name this candidate site', `Site ${app.raw.sites.features.filter(f => f.properties.user).length + 1}`);
  if (!name) return;
  const f = addUserSite(pt,name);
  if (f) showFeature('sites', f);
}

function analysisHTML(a, base = {}) {
  const pt = a.pt;
  const lines = [];
  if (a.tapoff.f) lines.push(lineTo(pt, a.tapoff.f.geometry.coordinates, '#0b8043', `Tap-off ${a.tapoff.d.toFixed(1)} km`));
  if (a.cgs.f) lines.push(lineTo(pt, a.cgs.f.geometry.coordinates, '#7627bb', `CGS ${a.cgs.d.toFixed(1)} km`));
  if (a.cng.f) lines.push(lineTo(pt, a.cng.f.geometry.coordinates, '#1a73e8', `CNG ${a.cng.d.toFixed(1)} km`));
  setSelection({ ...base, point: pt, lines: [...(base.lines || []), ...lines] });

  const bar = (label, v, w, note) => `<div class="bar"><div class="bar-l">${label}<small>${note}</small></div>
    <div class="bar-t"><div style="width:${Math.round(v * 100)}%"></div></div><div class="bar-v">${Math.round(v * w * 100)}<small>/${w * 100}</small></div></div>`;
  const ga = a.ga;
  const near = (lid, x, label, color) => x.f ? `<button class="kv" data-act="select" data-lid="${lid}" data-id="${esc(x.f.properties.id)}">
      <span class="dot" style="background:${color}"></span><span>${label}<small>${esc(x.f.properties.name)}</small></span><b>${fmtKm(x.d)}</b></button>` : '';
  return `
    <div class="score-card">
      <div class="gauge" style="--v:${a.score};--c:${scoreColor(a.score)}"><span>${a.score}</span><small>/100</small></div>
      <div><b>Gas-offtake score</b><p class="hint">Network access indicator: proximity to listed tap-offs, CNG stations and city gates. Counts are not measured demand or buyer acceptance. Offtake and feedstock each carry 25% of the site score; route costs are scored separately in Cost & margin (30%).</p></div>
    </div>
    ${bar('Nearness to GAIL tap-off', a.P, WEIGHTS.tapoff, `0 at ${LIMITS.tapoffKm} km`)}
    ${bar('CNG stations within 25 km', a.C, WEIGHTS.cng, `${a.n25} of ${LIMITS.cngFull} for full`)}
    ${bar('Nearness to a CGS', a.G, WEIGHTS.cgs, `0 at ${LIMITS.cgsKm} km`)}
    <h3>Nearest buyers and injection</h3>
    <div class="kvs">
      ${near('ipsv', a.tapoff, 'GAIL tap-off IP/SV', '#0b8043')}
      ${near('cgs', a.cgs, 'City gate station', '#7627bb')}
      ${near('mother', a.mother, 'Operational mother station', '#174ea6')}
      ${near('cng', a.cng, 'Operational CNG station', '#1a73e8')}
      ${near('plants', a.plant, 'Nearest registered CBG plant', '#188038')}
    </div>
    <h3>CGD area intake · caps CGD-route offtake</h3><p class="hint">GA residual capacity, summed with adjacent GAs, caps the GAIL offtake credit on the CGD and cascade routes (GOBARdhan handbook cl. 5.3.1). Trunk injection is not capped. It is not a project-specific offtake commitment.</p>
    ${ga ? `<table class="fields">
      <tr><th>Geographical area</th><td>${esc(ga.code)} ${esc(ga.name || '')}</td></tr>
      ${ga.cgd ? `<tr><th>CGD entity</th><td>${esc(ga.cgd)}</td></tr>` : ''}
      ${ga.intake_tpd != null ? `<tr><th>Intake capacity</th><td>${ga.intake_tpd} TPD</td></tr><tr><th>Committed</th><td>${ga.committed_tpd} TPD</td></tr>
      <tr><th>Residual</th><td><b>${ga.residual_tpd} TPD</b> ${ga.category ? `<span class="tag">${esc(ga.category)}</span>` : ''}</td></tr>` : ''}
      <tr><th>How GA was found</th><td class="muted">${esc(ga.how)}</td></tr></table>` : '<p class="muted">No GA found for this point.</p>'}
    <h3>Competition within ${CLUSTER_RADIUS_KM} km</h3>
    <p>${a.plants75.length} registered CBG plants, ${a.plants75Tpd.toFixed(1)} TPD in total. ${a.tapoff75.length} tap-off IP/SVs in range.</p>
    <div class="mini-legend">${Object.entries(PLANT_STATUS_COLORS).map(([k, v]) => `<span><i style="background:${v}"></i>${k} ${a.plants75.filter(x => x.f.properties.status === k).length}</span>`).join('')}</div>
    <details><summary>Operational CNG within 25 km (${a.cng25.length}) · within 50 km: ${a.cng50}</summary>
      <div class="list">${a.cng25.map(x => listItem('cng', x.f, x.f.properties.operator, x.d)).join('') || '<p class="muted">None</p>'}</div></details>
    <details><summary>Registered plants within ${CLUSTER_RADIUS_KM} km (${a.plants75.length})</summary>
      <div class="list">${a.plants75.map(x => listItem('plants', x.f, `${x.f.properties.tpd ?? '?'} TPD · ${x.f.properties.status}`, x.d)).join('')}</div></details>
    <div class="row-btns">
      <button class="chip" data-act="ring" data-pt="${pt}" data-r="25">25 km ring</button>
      <button class="chip" data-act="ring" data-pt="${pt}" data-r="75">75 km ring</button>
      <a class="chip" href="${gmaps(pt)}" target="_blank" rel="noopener">Open in Google Maps</a>
    </div>`;
}

// ---------- events ----------
function onBodyClick(e) {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const pt = b.dataset.pt ? b.dataset.pt.split(',').map(Number) : null;
  switch (b.dataset.act) {
    case 'copy': copy(b.dataset.txt); break;
    case 'analyse': showPoint(pt, app.selected?.f?.properties?.name ? `Near ${app.selected.f.properties.name}` : null); break;
    case 'select': {
      const f = app.raw[b.dataset.lid]?.features.find(x => String(x.properties.id) === b.dataset.id);
      if (f) showFeature(b.dataset.lid, f, { fly: true });
      break;
    }
    case 'ring': addRing(pt, +b.dataset.r); toast(`${b.dataset.r} km ring added. Clear it from Layers.`); break;
    case 'save-site': saveSite(pt); break;
    case 'rename-site': { const n = prompt('New name'); if (n) { const f = renameUserSite(b.dataset.id, n); if (f) showFeature('sites', f); } break; }
    case 'remove-site': if (confirm('Remove this saved site?')) { removeUserSite(b.dataset.id); closePanel(); } break;
  }
}

export const distanceFromSelected = pt => app.selected?.f?.geometry?.type === 'Point' ? km(app.selected.f.geometry.coordinates, pt) : null;
