// Habitation / CPCB setback: OSM building → residential → Open Buildings → place.
// Model 9.0.2: dwelling = building=* + landuse=residential + Open Buildings (conf ≥ 0.75).
// Place nodes alone within 300 m are amber, not a fail.
import { HABITATION_SETBACK, BUILDINGS_MIN_CONFIDENCE } from './config/model-config.js';
import { km } from './lib/geo.js';
import { habitationFromGrid, habitationFromOverture } from '../shared/overture-habitation.js';

const DWELLING_BASES = new Set(['building', 'residential', 'open_buildings', 'habitation_grid', 'building_cluster']);

/** Approximate distance from pin to a building cell/footprint centre, less half sqrt(area) as edge proxy. */
function buildingEdgeKm(pt, b) {
  const c = b.at || b.c || (Number.isFinite(b.lon) && Number.isFinite(b.lat) ? [b.lon, b.lat] : null);
  if (!c) return null;
  const centreKm = km(pt, c);
  const area = b.areaM2 ?? b.footprintAreaM2 ?? 0;
  const halfEdgeKm = area > 0 ? Math.sqrt(area) / 2 / 1000 : 0;
  return Math.max(0, centreKm - halfEdgeKm);
}

function asList(x) {
  if (!x) return [];
  if (Array.isArray(x)) return x;
  if (Number.isFinite(x.d) || Number.isFinite(x.km)) return [x];
  if (Array.isArray(x.nearest)) return x.nearest;
  if (Array.isArray(x.cells)) return x.cells;
  return [];
}

function openBuildingsList(live = {}) {
  const minConf = BUILDINGS_MIN_CONFIDENCE ?? 0.75;
  const raw = [
    ...asList(live.openBuildings),
    ...asList(live.buildings?.openBuildings),
    ...asList(live.osm?.openBuildings),
    // buildings.nearest / cells only when tagged as Open Buildings (confidence or source).
    ...asList(live.buildings?.nearest).filter(b => (b.confidence ?? b.conf) != null || /open.?build/i.test(b.source || '')),
    ...asList(live.buildings?.cells).filter(b => (b.confidence ?? b.conf) != null || /open.?build/i.test(b.source || '') || b.footprintAreaM2 != null),
  ];
  return raw.filter(b => {
    const conf = b.confidence ?? b.conf;
    if (conf != null && Number.isFinite(conf) && conf < minConf) return false;
    return true;
  });
}

/**
 * Pick nearest habitation distance with basis label.
 * Dwelling bases: OSM building, OSM residential, Google Open Buildings.
 * Place nodes are last resort (amber under 300 m, not fail).
 * @returns {{ km: number|null, basis: string|null, name?: string, kind?: string, source?: string }}
 */
export function habitationDistance(pt, live = {}) {
  if (!pt) return { km: null, basis: null };

  const candidates = [];

  const osmBuildings = asList(live.osm?.buildings)
    .concat(asList(live.buildings?.osm))
    // Legacy: buildings.nearest without Open Buildings confidence = OSM/generic footprints.
    .concat(asList(live.buildings?.nearest).filter(b => (b.confidence ?? b.conf) == null && !/open.?build/i.test(b.source || '')));
  for (const b of osmBuildings) {
    const d = Number.isFinite(b.d) ? b.d : buildingEdgeKm(pt, b);
    if (d != null && Number.isFinite(d)) {
      candidates.push({
        km: +d.toFixed(3), basis: 'building', name: b.name || 'Building footprint',
        kind: 'building', step: b.step || 'live', source: b.source || 'OSM building=*',
      });
    }
  }

  for (const r of asList(live.osm?.residential)) {
    // Ignore Overture habitation_grid rows that were historically stuffed into residential.
    if (r.basis === 'habitation_grid' || r.basis === 'building_cluster') continue;
    if (!Number.isFinite(r.d) && !Number.isFinite(r.km)) continue;
    const d = Number.isFinite(r.d) ? r.d : r.km;
    candidates.push({
      km: +d.toFixed(3), basis: 'residential', name: r.name || 'Residential area',
      kind: r.kind || 'residential', step: r.step || 'live', source: 'OSM landuse=residential',
    });
  }

  const obSnap = live.buildings?.setback;
  if (obSnap && (Number.isFinite(obSnap.km) || obSnap.pending)) {
    if (Number.isFinite(obSnap.km)) {
      candidates.push({
        km: +obSnap.km.toFixed(3), basis: 'open_buildings',
        name: 'Open Buildings 50 m grid',
        kind: 'open_buildings', step: 'snapshot',
        source: 'Google Open Buildings 50 m occupancy',
        confidence: BUILDINGS_MIN_CONFIDENCE ?? 0.75,
      });
    }
  } else {
    for (const b of openBuildingsList(live)) {
      const d = Number.isFinite(b.d) ? b.d : buildingEdgeKm(pt, b);
      if (d != null && Number.isFinite(d)) {
        candidates.push({
          km: +d.toFixed(3), basis: 'open_buildings',
          name: b.name || 'Open Buildings footprint',
          kind: 'open_buildings', step: b.step || 'snapshot',
          source: 'Google Open Buildings',
          confidence: b.confidence ?? b.conf ?? null,
        });
      }
    }
  }

  // Optional Overture 100 m habitation grid (≥10 buildings) as dwelling evidence.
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
  if (fromGrid && Number.isFinite(fromGrid.km)) {
    candidates.push({
      ...fromGrid,
      basis: fromGrid.basis || 'habitation_grid',
      source: fromGrid.source || 'Overture habitation grid',
    });
  }

  if (candidates.length) {
    candidates.sort((a, b) => a.km - b.km);
    return candidates[0];
  }

  const placeTags = /^(city|town|village|hamlet|suburb|neighbourhood|isolated_dwelling)$/;
  const placeRows = [
    ...asList(live.osm?.villages),
    ...asList(live.osm?.places),
  ].filter(p => Number.isFinite(p.d) && placeTags.test(p.kind || p.place || ''));
  placeRows.sort((a, b) => a.d - b.d);
  const place = placeRows[0];
  if (place) {
    return {
      km: +place.d.toFixed(3), basis: 'place', name: place.name || 'Settlement',
      kind: place.kind || place.place || 'place', step: place.step || 'live',
      source: 'OSM place node',
    };
  }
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
 * Gate for habitation / CPCB setback (Model 9.0.2).
 * CPCB March 2022 fail line: 300 m to nearest dwelling, 100 m to any well or water course.
 * Place node alone within 300 m → amber review, not fail.
 * 1.5 km is advisory only.
 */
export function setbackGate(H, cfg = HABITATION_SETBACK, field, live = null) {
  const advisory = cfg.advisoryKm ?? cfg.km ?? 1.5;
  const regulatory = cfg.regulatoryKm ?? 0.3;
  const waterKm = cfg.watercourseKm ?? 0.1;
  const d = H?.km, basis = H?.basis;
  const basisNote = basis === 'habitation_grid' || basis === 'building_cluster'
    ? 'Overture 100 m habitation cell (≥10 buildings)'
    : basis === 'building' ? 'OSM building footprint edge'
      : basis === 'residential' ? 'OSM residential polygon edge'
        : basis === 'open_buildings' ? 'Google Open Buildings footprint'
          : basis === 'place' ? 'OSM place node'
            : 'unknown basis';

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

  // Model 9.0.2: place marker alone within 300 m is amber, not a dwelling fail.
  if (basis === 'place' && regulatory != null && d < regulatory) {
    return {
      ok: null, kind: 'setback', status: 'review', severity: 'material',
      basis, km: d,
      text: 'settlement marker nearby - check on the ground',
    };
  }

  if (basis === 'open_buildings' && Number.isFinite(d)) {
    const obNote = live?.buildings?.setback?.text;
    const m = d * 1000;
    if (m < 250) {
      return {
        ok: false, kind: 'setback', status: 'fail', severity: 'critical', basis, km: d,
        text: `Mapped habitation ${d.toFixed(2)} km (${basisNote}) — within 250 m Open Buildings setback (fail).`,
      };
    }
    if (m < 350) {
      return {
        ok: null, kind: 'setback', status: 'review', severity: 'material', basis, km: d,
        text: obNote || `Mapped habitation ${d.toFixed(3)} km (${basisNote}) — 250–350 m band; measure on site.`,
      };
    }
  }

  if (regulatory != null && d < regulatory && DWELLING_BASES.has(basis)) {
    return {
      ok: false, kind: 'setback', status: 'fail', severity: 'critical',
      basis, km: d,
      text: `Mapped dwelling ${d.toFixed(2)} km (${basisNote}) below CPCB March 2022 fail line of ${Math.round(regulatory * 1000)} m.`,
    };
  }
  // Unknown basis under 300 m: treat as dwelling fail (conservative).
  if (regulatory != null && d < regulatory) {
    return {
      ok: false, kind: 'setback', status: 'fail', severity: 'critical',
      basis, km: d,
      text: `Mapped dwelling ${d.toFixed(2)} km (${basisNote}) below CPCB March 2022 fail line of ${Math.round(regulatory * 1000)} m.`,
    };
  }

  if (d < advisory) {
    return {
      ok: true, kind: 'setback', status: 'pass', severity: null, advisory: true, basis, km: d,
      text: `Mapped habitation ${d.toFixed(2)} km (${basisNote}). CPCB dwelling fail line ${Math.round(regulatory * 1000)} m clear. Advisory: prefer ≥${advisory} km from the village edge.`,
    };
  }
  return {
    ok: true, kind: 'setback', status: 'pass', severity: null, basis, km: d,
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

export { DWELLING_BASES };
