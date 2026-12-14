/**
 * UI 9.4 — pin drag: ghost at previous spot, 400 ms re-score, delta chip, Compare these two.
 */
import { app } from './app.js';
import { km } from './lib/geo.js';

export const RESCORE_MS = 400;

let ghostMarker = null;
let ghostPt = null;
let ghostScore = null;
let deltaEl = null;
let timer = null;

function ensureDeltaChip() {
  if (typeof document === 'undefined') return null;
  if (deltaEl) return deltaEl;
  deltaEl = document.getElementById('pin-delta-chip');
  if (!deltaEl) {
    deltaEl = document.createElement('div');
    deltaEl.id = 'pin-delta-chip';
    deltaEl.className = 'pin-delta-chip';
    deltaEl.hidden = true;
    document.body.appendChild(deltaEl);
  }
  return deltaEl;
}

export function getGhostPin() {
  return ghostPt ? { pt: ghostPt, score: ghostScore } : null;
}

export function clearGhostPin() {
  ghostMarker?.remove();
  ghostMarker = null;
  ghostPt = null;
  ghostScore = null;
  if (deltaEl) deltaEl.hidden = true;
  clearTimeout(timer);
  timer = null;
}

/** Drop a translucent ghost at the previous pin before a drag re-score. */
export async function placeGhostPin(pt, score = null) {
  if (!app.map || !pt) return;
  ghostPt = pt;
  ghostScore = score;
  if (!ghostMarker) {
    const maplibregl = (await import('maplibre-gl')).default;
    const el = document.createElement('div');
    el.className = 'drop-pin drop-pin--ghost';
    el.title = 'Previous pin';
    ghostMarker = new maplibregl.Marker({ element: el, anchor: 'bottom', draggable: false }).setLngLat(pt).addTo(app.map);
  } else ghostMarker.setLngLat(pt);
}

/**
 * After drag end: keep ghost, debounce re-score, show delta vs ghost score.
 * @param {Function} rescore (pt) => Promise|void — caller runs showPoint / evaluate
 */
export function onPinDragEnd(newPt, { previousPt, previousScore, rescore } = {}) {
  if (previousPt) placeGhostPin(previousPt, previousScore);
  clearTimeout(timer);
  timer = setTimeout(async () => {
    timer = null;
    const result = await rescore?.(newPt);
    const nextScore = result?.score ?? result?.score?.score ?? (typeof result === 'number' ? result : null);
    paintDelta(nextScore, newPt);
    return result;
  }, RESCORE_MS);
}

export function paintDelta(nextScore, newPt) {
  const chip = ensureDeltaChip();
  if (!chip) return;
  if (ghostScore == null || nextScore == null || !Number.isFinite(+ghostScore) || !Number.isFinite(+nextScore)) {
    chip.hidden = true;
    return;
  }
  const delta = +nextScore - +ghostScore;
  const sign = delta > 0 ? '+' : '';
  const dist = ghostPt && newPt ? km(ghostPt, newPt) : null;
  chip.hidden = false;
  chip.innerHTML = `
    <span class="pin-delta-chip__val">${sign}${delta.toFixed(1)} vs ghost pin</span>
    ${dist != null ? `<small>${dist < 10 ? dist.toFixed(1) : Math.round(dist)} km apart</small>` : ''}
    <button type="button" class="map-chip-btn" data-compare-pins>Compare these two</button>`;
}

export function initPinCompare(onCompare) {
  const chip = ensureDeltaChip();
  chip?.addEventListener('click', e => {
    if (!e.target.closest('[data-compare-pins]')) return;
    onCompare?.({ ghost: ghostPt, ghostScore, current: app.selected?.point });
  });
}
