/**
 * UI 9.4 — linked map ↔ panel selection (hover highlight, click select, Esc clear).
 * Click selects without MapLibre popups; hover may show a light tooltip.
 */
import { app } from './app.js';
import { flyToFeature, setSelection, clearSelection } from './mapcore.js';

let selected = null; // { lid, id, feature }
let hovered = null;
const listeners = new Set();

export function onMapSelection(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  const detail = { selected, hovered };
  listeners.forEach(fn => fn(detail));
  if (typeof document !== 'undefined') {
    document.dispatchEvent(new CustomEvent('map-selection', { detail }));
  }
}

export function getMapSelection() {
  return selected;
}

export function selectionKey(lid, id) {
  return `${lid}:${id}`;
}

/** Highlight a feature on the map (doubled halo) and optionally sync the panel row. */
export function selectMapFeature(lid, feature, { fly = false, scrollPanel = true } = {}) {
  if (!feature) return clearMapSelection();
  const id = feature.properties?.id ?? feature.properties?.code ?? feature.properties?.name;
  selected = { lid, id: String(id), feature };
  const pt = feature.geometry?.type === 'Point' ? feature.geometry.coordinates : null;
  try { setSelection({ point: pt }); } catch { /* map not ready / test stub */ }
  if (fly) {
    try { flyToFeature(feature); } catch { /* map not ready / test stub */ }
  }
  if (scrollPanel) scrollPanelToSelection(selected);
  markPanelRows(selected);
  emit();
  return selected;
}

export function hoverMapFeature(lid, feature) {
  hovered = feature ? { lid, id: String(feature.properties?.id ?? feature.properties?.code ?? ''), feature } : null;
  emit();
  return hovered;
}

export function clearMapSelection() {
  selected = null;
  hovered = null;
  try { clearSelection(); } catch { /* map not ready / test stub */ }
  markPanelRows(null);
  emit();
}

function markPanelRows(sel) {
  if (typeof document === 'undefined') return;
  for (const row of document.querySelectorAll('[data-sel-key]')) {
    const on = !!(sel && row.dataset.selKey === selectionKey(sel.lid, sel.id));
    row.classList.toggle('is-selected', on);
    row.classList.toggle('map-sel-row', true);
    if (on) row.setAttribute('aria-current', 'true');
    else row.removeAttribute('aria-current');
  }
}

export function scrollPanelToSelection(sel) {
  if (!sel || typeof document === 'undefined') return;
  const root = document.getElementById('panel-body');
  const row = root?.querySelector(`[data-sel-key="${CSS.escape(selectionKey(sel.lid, sel.id))}"]`);
  if (!row || !root) return;
  const top = root.scrollTop + row.getBoundingClientRect().top - root.getBoundingClientRect().top - 48;
  root.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  row.classList.add('is-selected', 'flash-select');
  setTimeout(() => row.classList.remove('flash-select'), 900);
}

/** Panel row → map: zoom + highlight. */
export function selectFromPanelRow(lid, id) {
  const f = app.raw?.[lid]?.features?.find(x => String(x.properties.id) === String(id)
    || String(x.properties.code) === String(id));
  if (!f) return null;
  return selectMapFeature(lid, f, { fly: true, scrollPanel: false });
}

/** Doubled marker radius expression helper for paint. */
export function selectedSizeExpr(base = 7, selectedId = null) {
  if (selectedId == null) return base;
  return ['case', ['==', ['to-string', ['get', 'id']], String(selectedId)], base * 2, base];
}
