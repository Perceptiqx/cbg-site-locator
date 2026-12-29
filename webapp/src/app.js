// Shared state for the atlas. Every module imports this one object.
export const app = {
  map: null,
  raw: {},        // layerId -> full FeatureCollection as loaded
  view: {},       // layerId -> FeatureCollection after filters
  cfg: {},        // layerId -> layer config (built-in and imported)
  order: [],      // layer ids in panel order
  visible: {},    // layerId -> bool
  facets: {},     // layerId -> { field -> Set of allowed values } (missing = all)
  range: {},      // layerId -> minimum value of cfg.range.field
  ga: {}, states: [], links: null,
  basemap: 'streets', terrain: false,
  selected: null,
};

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

let toastTimer;
export function toast(msg, ms = 2600) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
    // Clear text so hidden toasts cannot fail Playwright body text asserts.
    if (el.textContent === msg) el.textContent = '';
  }, ms);
}

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied'); }
  catch { prompt('Copy:', text); }
}

export const gmaps = ([lon, lat]) => `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
export const gdir = ([lon, lat]) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;
export const gstreet = ([lon, lat]) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lon}`;
