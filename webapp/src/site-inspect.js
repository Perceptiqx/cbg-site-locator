// Inspect nearby focus features without replacing the active site analysis.
import { app, $, esc } from './app.js';
import { fmtKm } from './lib/geo.js';

const card = () => $('#inspect-card');

export function siteAnalysisActive() {
  if (typeof document === 'undefined') return false;
  return !!(document.getElementById('panel')?.classList.contains('open') && document.getElementById('feas'));
}

export function hitFocus(point) {
  const map = app.map;
  const layers = ['ov-focus-halo', 'ov-focus-label'].filter(id => map.getLayer(id));
  if (!layers.length) return null;
  const fs = map.queryRenderedFeatures(
    [[point.x - 7, point.y - 7], [point.x + 7, point.y + 7]],
    { layers },
  );
  return fs[0] || null;
}

/** Chosen-route cascade / tap-off / substation markers (Site mode overlays). */
export function hitSiteStation(point) {
  const map = app.map;
  if (!map?.queryRenderedFeatures) return null;
  const layers = ['ov-site-stations', 'ov-site-stations-label'].filter(id => map.getLayer?.(id));
  if (!layers.length) return null;
  const fs = map.queryRenderedFeatures(
    [[point.x - 10, point.y - 10], [point.x + 10, point.y + 10]],
    { layers },
  );
  return fs[0] || null;
}

/** Open the inspect card for a numbered cascade station (board 10 tapped-station). */
export function inspectSiteStation(feature) {
  if (!feature) return;
  const p = feature.properties || {};
  const label = p.fullName || p.name || p.label || 'Cascade station';
  const kind = /^\d+$/.test(String(p.label || '')) ? `Cascade station ${p.label}` : (p.kind || 'Chosen route station');
  inspectNeighbor(
    {
      name: label,
      kind,
      label: p.label,
      group: 'cascade',
      category: kind,
      d: p.d,
      operator: p.operator,
      status: p.status,
    },
    feature.geometry,
    { layerLabel: 'Chosen route station' },
  );
}

function rowsFromProps(p) {
  const rows = [
    ['Type', p.kind || p.group || p.category],
    ['Distance from pin', Number.isFinite(+p.d) ? fmtKm(+p.d) : null],
    ['Depth to water', p.depth != null ? `${(+p.depth).toFixed(1)} m` : null],
    ['Reading date', p.date || null],
    ['Operator', p.operator || null],
    ['Host', p.host || null],
    ['District', p.district || null],
    ['State', p.state || null],
    ['Capacity', p.tpd != null ? `${p.tpd} TPD` : null],
    ['Linked CBG plants', p.mapped_plants != null ? String(p.mapped_plants) : null],
    ['Primary linked plant', p.primary_plant || null],
    ['Status', p.status || (p.stale ? 'Reading > 2 months old' : null)],
    ['Location source', p.precision || p.location_precision || null],
  ];
  return rows.filter(([, v]) => v != null && v !== '').map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('');
}

export function closeInspect() {
  const el = card();
  if (!el) return;
  el.classList.remove('open', 'expanded');
  el.innerHTML = '';
}

export function inspectNeighbor(props = {}, geometry, { layerLabel } = {}) {
  const el = card();
  if (!el) return;
  const pt = geometry?.type === 'Point' ? geometry.coordinates : null;
  const name = props.name || props.label || layerLabel || 'Nearby feature';
  const summary = [props.kind || props.group || props.category || layerLabel, Number.isFinite(+props.d) ? fmtKm(+props.d) : null].filter(Boolean).join(' · ');
  el.innerHTML = `
    <div class="inspect-head">
      <div><b>${esc(name)}</b><small>${esc(summary)}</small></div>
      <button type="button" class="icon-btn" data-inspect-close aria-label="Close">✕</button>
    </div>
    <p class="hint">Site analysis stays pinned. Close this card anytime — Esc closes it first.</p>
    <div class="inspect-body"><table class="fields">${rowsFromProps(props)}</table></div>
    <div class="inspect-actions">
      ${pt ? `<button type="button" class="chip" data-inspect-analyse data-pt="${pt}">Analyse here instead</button>` : ''}
      <button type="button" class="chip" data-inspect-close>Close</button>
    </div>`;
  el.classList.add('open', 'expanded');
  el.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-inspect-close')) { closeInspect(); return; }
    if (b.hasAttribute('data-inspect-analyse')) {
      const next = b.dataset.pt.split(',').map(Number);
      closeInspect();
      document.dispatchEvent(new CustomEvent('analyse-point', { detail: { pt: next, title: name } }));
    }
  };
}

export function inspectFromLayerFeature(lid, f) {
  const c = app.cfg[lid];
  const p = { ...f.properties, kind: f.properties.category || c?.kind || c?.label, group: lid };
  inspectNeighbor(p, f.geometry, { layerLabel: c?.label });
}

export function initInspectCard() {
  // Placeholder element is created in index.html; Esc handling lives in main.js.
}
