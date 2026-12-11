// Habitation / CPCB setback: Overture 100 m grid (≥10 buildings) → building → OSM residential → place.
import { HABITATION_SETBACK } from './config/model-config.js';
import { km } from './lib/geo.js';
import { habitationFromGrid, habitationFromOverture } from '../shared/overture-habitation.js';

/** Approximate distance from pin to a building cell/footprint centre, less half sqrt(area) as edge proxy. */
function buildingEdgeKm(pt, b) {
  const c = b.at || b.c || (Number.isFinite(b.lon) && Number.isFinite(b.lat) ? [b.lon, b.lat] : null);
  if (!c) return null;
  const centreKm = km(pt, c);
  const area = b.areaM2 ?? b.footprintAreaM2 ?? 0;
  const halfEdgeKm = area > 0 ? Math.sqrt(area) / 2 / 1000 : 0;
  return Math.max(0, centreKm - halfEdgeKm);
}

/**
 * Pick nearest habitation distance with basis label.
 * @returns {{ km: number|null, basis: 'habitation_grid'|'building'|'residential'|'place'|null, name?: string, kind?: string }}
 */
export function habitationDistance(pt, live = {}) {
  if (!pt) return { km: null, basis: null };

  // Model 8.6: Overture 100 m habitation grid — setback = nearest cell with ≥10 buildings.
  const cells = live.habitation
    || live.overture?.habitation
    || live.settlements
    || live.overture?.settlements
    || live.osm?.habitation
    || live.osm?.settlements
    || [];
  const fromGrid = habitationFromGrid(pt, cells)
    || (live.overture?.habitationNearest && Number.isFinite(live.overture.habitationNearest.km)
      ? live.overture.habitationNearest : null)
    || habitationFromOverture(pt, cells);
  if (fromGrid && Number.isFinite(fromGrid.km)) return fromGrid;

  const buildings = live.buildings?.nearest || live.buildings?.cells || live.osm?.buildings || [];
  let bestB = null, bestBd = Infinity;
  for (const b of buildings) {
    const d = buildingEdgeKm(pt, b);
    if (d != null && d < bestBd) { bestBd = d; bestB = b; }
  }
  if (bestB && Number.isFinite(bestBd)) {
    return { km: +bestBd.toFixed(3), basis: 'building', name: bestB.name || 'Building footprint', kind: 'building', step: bestB.step || 'snapshot' };
  }
  const res = live.osm?.residential?.[0];
  if (res && Number.isFinite(res.d)) {
    return { km: +res.d.toFixed(3), basis: 'residential', name: res.name || 'Residential area', kind: res.kind || 'residential', step: res.step || 'live' };
  }
  const place = live.osm?.villages?.[0] || live.osm?.places?.[0];
  if (place && Number.isFinite(place.d)) {
    return { km: +place.d.toFixed(3), basis: 'place', name: place.name || 'Settlement', kind: place.kind || place.place || 'place', step: place.step || 'live' };
  }
  // places.ok false / missing → unknown (widens range; never lowers score)
  if (live.osm?.parts?.places?.ok === false || live.err?.osm) return { km: null, basis: null, step: 'missing' };
  return { km: null, basis: null, step: 'missing' };
}

/** Nearest well or water course distance (km) from OSM water / mapped wells (not CGWB monitoring stations). */
export function nearestWellOrWatercourseKm(live = {}) {
  const water = live.osm?.water || live.water || [];
  const wells = live.osm?.wells || live.wells || [];
  let best = Infinity;
  for (const w of water) {
    if (!Number.isFinite(w.d)) continue;
    const kind = `${w.kind || ''} ${w.natural || ''} ${w.water || ''} ${w.name || ''}`.toLowerCase();
    if (/well|bore|canal|river|stream|drain|waterway|reservoir|pond|tank|lake|creek/.test(kind) || !kind.trim()) {
      best = Math.min(best, w.d);
    }
  }
  for (const w of wells) {
    if (Number.isFinite(w.d)) best = Math.min(best, w.d);
  }
  return Number.isFinite(best) && best < Infinity ? best : null;
}

/**
 * Gate for habitation / CPCB setback (Model 9.0).
 * CPCB March 2022 fail line: 300 m to nearest dwelling, 100 m to any well or water course.
 * 1.5 km is advisory only (note, not fail/review that blocks).
 */
export function setbackGate(H, cfg = HABITATION_SETBACK, field, live = null) {
  const advisory = cfg.advisoryKm ?? cfg.km ?? 1.5;
  const regulatory = cfg.regulatoryKm ?? 0.3;
  const waterKm = cfg.watercourseKm ?? 0.1;
  const d = H?.km, basis = H?.basis;
  const basisNote = basis === 'habitation_grid' || basis === 'building_cluster'
    ? 'Overture 100 m habitation cell (≥10 buildings)'
    : basis === 'building' ? 'building footprint edge'
      : basis === 'residential' ? 'OSM residential polygon edge'
        : basis === 'place' ? 'OSM place node' : 'unknown basis';

  if (field === 'pass' || field === 'fail') {
    return { ok: field === 'pass', kind: 'setback', status: field, severity: field === 'fail' ? 'critical' : null, text: `Habitation setback: field check ${field} (${d == null ? 'distance pending' : `${d.toFixed(2)} km on ${basisNote}`}; CPCB dwelling ${regulatory} km).` };
  }

  // Well / water-course CPCB fail line (100 m).
  const ww = live ? nearestWellOrWatercourseKm(live) : (Number.isFinite(H?.watercourseKm) ? H.watercourseKm : null);
  if (Number.isFinite(ww) && ww < waterKm) {
    return {
      ok: false, kind: 'setback', status: 'fail', severity: 'critical',
      watercourseKm: ww,
      text: `Well / water course ${ww.toFixed(2)} km — below CPCB March 2022 fail line of ${Math.round(waterKm * 1000)} m.`,
    };
  }

  if (d == null) {
    return { ok: null, kind: 'setback', status: 'pending', severity: null, text: 'Habitation / setback verification pending.', advisoryKm: advisory };
  }
  if (regulatory != null && d < regulatory) {
    return {
      ok: false, kind: 'setback', status: 'fail', severity: 'critical',
      text: `Mapped dwelling ${d.toFixed(2)} km (${basisNote}) below CPCB March 2022 fail line of ${Math.round(regulatory * 1000)} m.`,
    };
  }
  // 1.5 km is advisory only — pass with a note when inside the advisory ring.
  if (d < advisory) {
    return {
      ok: true, kind: 'setback', status: 'pass', severity: null, advisory: true,
      text: `Mapped habitation ${d.toFixed(2)} km (${basisNote}). CPCB dwelling fail line ${Math.round(regulatory * 1000)} m clear. Advisory: prefer ≥${advisory} km from the village edge.`,
    };
  }
  return {
    ok: true, kind: 'setback', status: 'pass', severity: null,
    text: `Mapped habitation ${d.toFixed(2)} km (${basisNote}); beyond ${advisory} km advisory and CPCB ${Math.round(regulatory * 1000)} m dwelling fail line.`,
  };
}

/**
 * Dedicated well/watercourse gate when habitation is already assessed separately.
 * Kept for sitescore when live OSM water is attached on inputs.
 */
export function watercourseSetbackGate(live, cfg = HABITATION_SETBACK, field) {
  const waterKm = cfg.watercourseKm ?? 0.1;
  if (field === 'pass' || field === 'fail') {
    return { ok: field === 'pass', kind: 'watercourseSetback', status: field, text: `Well / water-course setback: field check ${field}.` };
  }
  const ww = nearestWellOrWatercourseKm(live || {});
  if (ww == null) {
    return { ok: null, kind: 'watercourseSetback', status: 'pending', text: 'Well / water-course distance pending.' };
  }
  if (ww < waterKm) {
    return {
      ok: false, kind: 'watercourseSetback', status: 'fail', severity: 'critical',
      km: ww,
      text: `Well / water course ${ww.toFixed(2)} km — below CPCB March 2022 fail line of ${Math.round(waterKm * 1000)} m.`,
    };
  }
  return {
    ok: true, kind: 'watercourseSetback', status: 'pass', km: ww,
    text: `Nearest well / water course ${ww.toFixed(2)} km (≥ ${Math.round(waterKm * 1000)} m CPCB fail line).`,
  };
}
