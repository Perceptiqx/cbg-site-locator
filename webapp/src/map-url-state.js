/**
 * UI 9.4 — URL state for pin, route, tab, layers, zoom, selection. Back button works.
 * Share links stay privacy-safe: no browser-local scenario payloads.
 */
import { app } from './app.js';

const LAYER_SHORT = {
  pipelines: 'pl', ipsv: 'ip', cng: 'cn', cgs: 'cg', mother: 'mo', plants: 'pt',
  kvks: 'kv', sources: 'so', sites: 'si', infra: 'in',
};
const LAYER_LONG = Object.fromEntries(Object.entries(LAYER_SHORT).map(([k, v]) => [v, k]));

export function parseAtlasState(href = (typeof location !== 'undefined' ? location.href : '')) {
  let url;
  try { url = new URL(href); } catch { return {}; }
  const q = url.searchParams;
  const out = {};
  const site = q.get('site')?.split(',');
  if (site?.length === 2 && site.every(v => Number.isFinite(Number(v)))) {
    const [lat, lon] = site.map(Number);
    if (Math.abs(lon) <= 180 && Math.abs(lat) <= 90) out.pin = [lon, lat];
  }
  if (q.get('route')) out.route = q.get('route');
  if (q.get('tab')) out.tab = q.get('tab');
  if (q.get('z') && Number.isFinite(+q.get('z'))) out.zoom = +q.get('z');
  if (q.get('sel')) {
    const [lid, id] = q.get('sel').split(':');
    if (lid && id) out.selection = { lid, id };
  }
  if (q.get('ly')) {
    const on = new Set(q.get('ly').split(',').map(s => LAYER_LONG[s] || s).filter(Boolean));
    out.layers = on;
  }
  return out;
}

export function buildAtlasUrl({
  href = (typeof location !== 'undefined' ? location.href : 'https://atlas.local/'),
  pin,
  route,
  tab,
  zoom,
  selection,
  layers,
} = {}) {
  const url = new URL(href);
  // Share links carry only atlas state — never private tokens or map hash.
  url.search = '';
  url.hash = '';
  if (pin && Number.isFinite(+pin[0]) && Number.isFinite(+pin[1])) {
    url.searchParams.set('site', `${(+pin[1]).toFixed(6)},${(+pin[0]).toFixed(6)}`);
  }
  if (route) url.searchParams.set('route', String(route));
  if (tab) url.searchParams.set('tab', String(tab));
  if (zoom != null && Number.isFinite(+zoom)) url.searchParams.set('z', (+zoom).toFixed(1));
  if (selection?.lid && selection?.id) url.searchParams.set('sel', `${selection.lid}:${selection.id}`);
  if (layers) {
    const codes = [...layers].map(id => LAYER_SHORT[id] || id).filter(Boolean);
    if (codes.length) url.searchParams.set('ly', codes.join(','));
  }
  return url.href;
}

/** Snapshot current app + UI into a shareable URL. */
export function currentAtlasUrl(extra = {}) {
  const pin = extra.pin || app.selected?.point
    || (app.selected?.f?.geometry?.type === 'Point' ? app.selected.f.geometry.coordinates : null);
  const layerSet = extra.layers || new Set(
    Object.entries(app.visible || {}).filter(([k, v]) => v && !k.startsWith('_')).map(([k]) => k),
  );
  return buildAtlasUrl({
    href: typeof location !== 'undefined' ? location.href : 'https://atlas.local/',
    pin,
    route: extra.route || app.selectedRoute || null,
    tab: extra.tab || null,
    zoom: extra.zoom ?? (app.map?.getZoom?.() ?? null),
    selection: extra.selection || null,
    layers: layerSet,
  });
}

let writing = false;

export function pushAtlasState(state, { replace = false } = {}) {
  if (typeof history === 'undefined') return;
  const url = buildAtlasUrl({ href: location.href, ...state });
  writing = true;
  if (replace) history.replaceState({ atlas: true, ...state }, '', url);
  else history.pushState({ atlas: true, ...state }, '', url);
  writing = false;
}

export function bindAtlasHistory(onPop) {
  if (typeof window === 'undefined') return () => {};
  const handler = () => {
    if (writing) return;
    onPop?.(parseAtlasState(location.href));
  };
  window.addEventListener('popstate', handler);
  return () => window.removeEventListener('popstate', handler);
}
