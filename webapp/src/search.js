// Search box: data features, coordinates, and places (Photon / OpenStreetMap).
import { app, $, esc } from './app.js';
import { parseLatLon, fmtKm, km } from './lib/geo.js';
import { iconURL } from './lib/icons.js';
import { showFeature, showPoint } from './panel.js';

let INDEX = [], results = [], active = -1, placeTimer, placeCtl;
const norm = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^\w\s.-]/g, ' ');

export function buildSearchIndex() {
  INDEX = [];
  for (const id of app.order) {
    const c = app.cfg[id];
    for (const f of app.raw[id]?.features || []) {
      const p = f.properties;
      const text = norm((c.search || ['name']).map(k => p[k]).join(' '));
      INDEX.push({ id, f, text, name: norm(p.name) });
    }
  }
}

function match(q) {
  const toks = norm(q).split(/\s+/).filter(Boolean);
  if (!toks.length) return [];
  const center = app.map.getCenter().toArray();
  return INDEX.filter(x => toks.every(t => x.text.includes(t)))
    .map(x => ({ ...x, s: (x.name.startsWith(toks[0]) ? 0 : x.name.includes(toks[0]) ? 1 : 2) + (x.f.geometry.type === 'Point' ? km(center, x.f.geometry.coordinates) / 1000 : 0.5) }))
    .sort((a, b) => a.s - b.s).slice(0, 8);
}

const icon = (id, p) => { const c = app.cfg[id]; return iconURL(c.render === 'icon' ? c.icon(p) : { shape: 'circle', color: c.color, glyph: '' }); };

function render() {
  const box = $('#results');
  if (!results.length) { box.classList.remove('show'); box.innerHTML = ''; return; }
  box.innerHTML = results.map((r, i) => {
    if (r.type === 'coord') return `<button class="res ${i === active ? 'on' : ''}" data-i="${i}"><span class="res-i">📍</span><span><b>${esc(r.label)}</b><small>Go to coordinates</small></span></button>`;
    if (r.type === 'place') return `<button class="res ${i === active ? 'on' : ''}" data-i="${i}"><span class="res-i">⌖</span><span><b>${esc(r.label)}</b><small>${esc(r.sub)}</small></span></button>`;
    if (r.type === 'head') return `<div class="res-h">${esc(r.label)}</div>`;
    const p = r.f.properties, c = app.cfg[r.id];
    const d = r.f.geometry.type === 'Point' ? fmtKm(km(app.map.getCenter().toArray(), r.f.geometry.coordinates)) : '';
    return `<button class="res ${i === active ? 'on' : ''}" data-i="${i}"><img class="res-i" src="${icon(r.id, p)}" alt=""><span><b>${esc(p.name)}</b><small>${esc(c.kind || c.label)}${p.operator ? ' · ' + esc(p.operator) : p.district ? ' · ' + esc(p.district) : ''}</small></span><em>${d}</em></button>`;
  }).join('');
  box.classList.add('show');
}

function choose(r) {
  if (!r || r.type === 'head') return;
  $('#results').classList.remove('show');
  if (r.type === 'coord') { app.map.flyTo({ center: r.pt, zoom: Math.max(12, app.map.getZoom()) }); showPoint(r.pt); return; }
  if (r.type === 'place') { if (r.bbox) app.map.fitBounds(r.bbox, { padding: 60, maxZoom: 14 }); else app.map.flyTo({ center: r.pt, zoom: 13 }); showPoint(r.pt, r.label); return; }
  $('#q').value = r.f.properties.name;
  showFeature(r.id, r.f, { fly: true });
}

async function places(q) {
  placeCtl?.abort(); placeCtl = new AbortController();
  try {
    const u = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5&lang=en&bbox=76.0,12.4,85.0,20.0&lat=17.0&lon=79.5`;
    const j = await (await fetch(u, { signal: placeCtl.signal })).json();
    const got = (j.features || []).map(f => {
      const p = f.properties;
      return { type: 'place', pt: f.geometry.coordinates, label: p.name || p.city || q, sub: [p.city, p.county, p.state].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i && v !== p.name).join(', '), bbox: p.extent ? [[p.extent[0], p.extent[3]], [p.extent[2], p.extent[1]]] : null };
    });
    if (got.length && $('#q').value.trim() === q) {
      results = [...results.filter(r => r.type !== 'place' && !(r.type === 'head' && r.label === 'Places')), { type: 'head', label: 'Places' }, ...got];
      render();
    }
  } catch { /* offline or blocked: data results still work */ }
}

export function initSearch() {
  const q = $('#q');
  q.addEventListener('input', () => {
    const v = q.value.trim(); active = -1;
    $('#q-clear').classList.toggle('show', !!v);
    const ll = parseLatLon(v);
    const data = match(v).map(x => ({ type: 'feature', ...x }));
    results = [...(ll ? [{ type: 'coord', pt: ll, label: `${ll[1]}, ${ll[0]}` }] : []), ...data];
    render();
    clearTimeout(placeTimer);
    if (v.length >= 3 && !ll) placeTimer = setTimeout(() => places(v), 350);
  });
  q.addEventListener('keydown', e => {
    const n = results.length; if (!n) return;
    const step = d => { do active = (active + d + n) % n; while (results[active].type === 'head'); render(); };
    if (e.key === 'ArrowDown') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(results[active < 0 ? results.findIndex(r => r.type !== 'head') : active]); }
    else if (e.key === 'Escape') { $('#results').classList.remove('show'); q.blur(); }
  });
  q.addEventListener('focus', () => results.length && render());
  $('#results').addEventListener('mousedown', e => { const b = e.target.closest('[data-i]'); if (b) { e.preventDefault(); choose(results[+b.dataset.i]); } });
  document.addEventListener('click', e => { if (!e.target.closest('.searchbox')) $('#results').classList.remove('show'); });
  $('#q-clear').onclick = () => { q.value = ''; results = []; render(); $('#q-clear').classList.remove('show'); q.focus(); };
  document.addEventListener('data-changed', buildSearchIndex);
  buildSearchIndex();
}
