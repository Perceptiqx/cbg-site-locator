// Map context menu stays on the boot path so right-click / long-press works
// before the heavier tools chunk loads.
import { app, $, copy, gdir, gstreet } from './app.js';
import { fmtLL } from './lib/geo.js';
import { addRing } from './mapcore.js';
import { showPoint, showFeature } from './panel.js';
import { addUserSite } from './saved-sites.js';

let ctxOpenedAt = 0;
let bound = false;
let measureFromMenu = null;

export function setContextMeasure(fn) {
  measureFromMenu = fn;
}

export function contextMenu(pt, x, y) {
  const m = $('#ctx');
  m.innerHTML = `
    <button data-c="copy"><b>${fmtLL(pt)}</b><small>Click to copy</small></button>
    <hr><button data-c="analyse">◎ Analyse this spot</button>
    <button data-c="save">＋ Save as candidate site</button>
    <button data-c="measure">📏 Measure land parcel from here</button>
    <button data-c="measure-dist">Straight-line distance from here</button>
    <button data-c="r25">◯ 25 km ring here</button>
    <button data-c="r75">◯ 75 km ring (cluster radius)</button>
    <hr><a href="${gdir(pt)}" target="_blank" rel="noopener">➜ Directions to here (Google Maps)</a>
    <a href="${gstreet(pt)}" target="_blank" rel="noopener">👁 Street View</a>
    <button data-c="center">⊕ Centre map here</button>`;
  const r = app.map.getContainer().getBoundingClientRect();
  m.style.left = Math.min(x, r.width - 260) + 'px';
  m.style.top = Math.min(y, r.height - 330) + 'px';
  m.classList.add('show');
  ctxOpenedAt = Date.now();
  m.onclick = e => {
    const b = e.target.closest('[data-c],a');
    if (!b) return;
    m.classList.remove('show');
    switch (b.dataset.c) {
      case 'copy': copy(fmtLL(pt)); break;
      case 'analyse': showPoint(pt); break;
      case 'save': {
        const n = prompt('Name this candidate site', 'New site');
        if (n) { const f = addUserSite(pt, n); if (f) showFeature('sites', f); }
        break;
      }
      case 'measure': measureFromMenu?.(true, pt, 'land'); break;
      case 'measure-dist': measureFromMenu?.(true, pt, 'distance'); break;
      case 'r25': addRing(pt, 25); break;
      case 'r75': addRing(pt, 75, '#0b8043'); break;
      case 'center': app.map.easeTo({ center: pt }); break;
    }
  };
}

/** Cancel a pending map long-press and hide the context menu (pin drag). */
export let cancelMapLongPress = () => {};

export function bindContextMenu(map = app.map) {
  if (bound || !map) return;
  bound = true;
  map.on('contextmenu', e => {
    e.preventDefault?.();
    contextMenu([e.lngLat.lng, e.lngLat.lat], e.point.x, e.point.y);
  });
  let pressTimer;
  const clearPress = () => { clearTimeout(pressTimer); pressTimer = null; };
  cancelMapLongPress = () => {
    clearPress();
    document.getElementById('ctx')?.classList.remove('show');
  };
  document.addEventListener('cancel-map-long-press', cancelMapLongPress);
  const pressOnPin = (ev) => !!ev?.originalEvent?.target?.closest?.('.drop-pin, .maplibregl-marker');
  map.on('touchstart', e => {
    if (e.points.length !== 1) return;
    if (pressOnPin(e)) return;
    pressTimer = setTimeout(() => contextMenu([e.lngLat.lng, e.lngLat.lat], e.point.x, e.point.y), 600);
  });
  // Pointer long-press (mouse / pen) — same 600 ms as touch; cancel on drag.
  // Pin drags last longer than 600 ms on a slow pointer; opening the menu mid-drag
  // steals map mousemove and the drop-pin never leaves the original spot.
  map.on('mousedown', e => {
    if (e.originalEvent?.button !== 0) return;
    if (pressOnPin(e)) return;
    const start = e.point;
    clearPress();
    pressTimer = setTimeout(() => contextMenu([e.lngLat.lng, e.lngLat.lat], e.point.x, e.point.y), 600);
    const onMove = (ev) => {
      if (Math.hypot(ev.point.x - start.x, ev.point.y - start.y) > 8) {
        clearPress();
        map.off('mousemove', onMove);
        map.off('mouseup', onUp);
      }
    };
    const onUp = () => {
      clearPress();
      map.off('mousemove', onMove);
      map.off('mouseup', onUp);
    };
    map.on('mousemove', onMove);
    map.on('mouseup', onUp);
  });
  ['touchend', 'touchmove', 'movestart'].forEach(ev => map.on(ev, clearPress));
  window.addEventListener('pointermove', (ev) => {
    if (!pressTimer) return;
    if (Math.hypot(ev.movementX || 0, ev.movementY || 0) > 0) clearPress();
  });
  document.addEventListener('click', e => {
    if (Date.now() - ctxOpenedAt < 450) return;
    if (!e.target.closest('#ctx')) $('#ctx')?.classList.remove('show');
  });
}
