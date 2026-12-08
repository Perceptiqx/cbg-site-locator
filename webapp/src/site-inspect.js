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

function rowsFromProps(p) {
  const rows = [
    ['Type', p.kind || p.group],
    ['Distance from pin', Number.isFinite(+p.d) ? fmtKm(+p.d) : null],
    ['Depth to water', p.depth != null ? `${(+p.depth).toFixed(1)} m` : null],
    ['Reading date', p.date || null],
    ['Operator', p.operator || null],
    ['Capacity', p.tpd != null ? `${p.tpd} TPD` : null],
    ['Status', p.status || (p.stale ? 'Reading > 2 months old' : null)],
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
  const summary = [props.kind || props.group || layerLabel, Number.isFinite(+props.d) ? fmtKm(+props.d) : null].filter(Boolean).join(' · ');
  el.innerHTML = `
    <div class="inspect-head">
      <div><b>${esc(name)}</b><small>${esc(summary)}</small></div>
      <button type="button" class="icon-btn" data-inspect-close aria-label="Close details">✕</button>
    </div>
    <p class="hint">Site analysis stays pinned. This is context inside the catchment, not a new pin.</p>
    <div class="inspect-body" hidden><table class="fields">${rowsFromProps(props)}</table></div>
    <div class="inspect-actions">
      <button type="button" class="chip" data-inspect-expand>Expand details</button>
      ${pt ? `<button type="button" class="chip" data-inspect-analyse data-pt="${pt}">Analyse here instead</button>` : ''}
      <button type="button" class="chip" data-inspect-close>Keep current site</button>
    </div>`;
  el.classList.add('open');
  el.classList.remove('expanded');
  el.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-inspect-close')) { closeInspect(); return; }
    if (b.hasAttribute('data-inspect-expand')) {
      const body = el.querySelector('.inspect-body');
      const on = body?.hasAttribute('hidden');
      if (body) body.toggleAttribute('hidden', !on);
      el.classList.toggle('expanded', !!on);
      b.textContent = on ? 'Hide details' : 'Expand details';
      return;
    }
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
  if (app.selected?.point && f.geometry?.type === 'Point') {
    // distance filled by caller when known; leave blank otherwise
  }
  inspectNeighbor(p, f.geometry, { layerLabel: c?.label });
}

export function initInspectCard() {
  // Placeholder element is created in index.html; nothing else to bind globally.
}
