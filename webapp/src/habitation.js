// Habitation / CPCB setback: OSM building → residential → Open Buildings → place.
// Model 9.0.2: dwelling = building=* + landuse=residential + Open Buildings (conf ≥ 0.75).
// Place nodes alone within 300 m are amber, not a fail.
import { HABITATION_SETBACK, BUILDINGS_MIN_CONFIDENCE } from './config/model-config.js';
import { km } from './lib/geo.js';
import { habitationFromGrid, habitationFromOverture } from '../shared/overture-habitation.js';

const DWELLING_BASES = new Set(['building', 'residential', 'open_buildings', 'habitation_grid', 'building_cluster']);

const STATUS_STRICTNESS = { fail: 0, pending: 1, review: 2, pass: 3 };

/** Strictest gate wins (fail over pending over review over pass). */
export function mergeSetbackGates(...gates) {
  const list = gates.filter(Boolean);
  if (!list.length) {
    return { ok: null, kind: 'setback', status: 'pending', severity: null, text: 'Habitation / setback verification pending.' };
  }
  list.sort((a, b) => (STATUS_STRICTNESS[a.status] ?? 9) - (STATUS_STRICTNESS[b.status] ?? 9));
  return list[0];
}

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
 * Gate from loadOpenBuildingsNear / dual-layer snapshot (authoritative for Open Buildings).
 */
export function gateFromOpenBuildingsSetback(ob) {
  if (!ob) return null;
  const status = ob.pending === true || ob.status === 'pending' ? 'pending' : (ob.status || null);
  if (!status) return null;
  const d = Number.isFinite(ob.km) ? ob.km : null;
  const basisNote = 'Google Open Buildings 50 m grid';
  let text = ob.text;
  if (!text) {
    if (status === 'pass' && d == null) text = `Open Buildings: no mapped occupancy within 2 km (${basisNote}).`;
    else if (status === 'pending') text = 'Open Buildings setback verification pending.';
    else if (d != null) text = `Open Buildings setback ${status} at ${d.toFixed(3)} km (${basisNote}).`;
    else text = `Open Buildings setback: ${status}.`;
  }
  const ok = status === 'pass' ? true : status === 'fail' ? false : null;
  return {
    ok,
    kind: 'setback',
    status,
    severity: status === 'fail' ? 'critical' : status === 'review' ? 'material' : null,
    basis: 'open_buildings',
    km: d,
    text,
    source: 'open_buildings_loader',
  };
}

/** Pending when the buildings loader did not produce a setback snapshot. */
function gateFromOpenBuildingsLoadState(live) {
  const snap = live?.buildings?.setback;
  if (snap) return gateFromOpenBuildingsSetback(snap);
  const b = live?.buildings;
  if (b?.pending === true || b?.error) {
    return {
      ok: null,
      kind: 'setback',
      status: 'pending',
      severity: null,
      basis: 'open_buildings',
      km: null,
      text: b.error
        ? `Open Buildings setback verification pending (${b.error}).`
        : 'Open Buildings setback verification pending.',
      source: 'open_buildings_loader',
    };
  }
  return null;
}

/** OSM / Overture / place dwelling rules (not Open Buildings — loader owns OB). */
function gateFromDwellingH(H, cfg = HABITATION_SETBACK) {
  if (!H || H.basis === 'open_buildings') return null;
  const advisory = cfg.advisoryKm ?? cfg.km ?? 1.5;
  const regulatory = cfg.regulatoryKm ?? 0.3;
  const d = H?.km;
  const basis = H?.basis;
  if (d == null) return null;
  const basisNote = basis === 'habitation_grid' || basis === 'building_cluster'
    ? 'Overture 100 m habitation cell (≥10 buildings)'
    : basis === 'building' ? 'OSM building footprint edge'
      : basis === 'residential' ? 'OSM residential polygon edge'
        : basis === 'place' ? 'OSM place node'
          : 'unknown basis';

  if (basis === 'place' && regulatory != null && d < regulatory) {
    return {
      ok: null, kind: 'setback', status: 'review', severity: 'material',
      basis, km: d,
      text: 'settlement marker nearby - check on the ground',
    };
  }

  if (regulatory != null && d < regulatory && DWELLING_BASES.has(basis)) {
    return {
      ok: false, kind: 'setback', status: 'fail', severity: 'critical',
      basis, km: d,
      text: `Mapped dwelling ${d.toFixed(2)} km (${basisNote}) below CPCB March 2022 fail line of ${Math.round(regulatory * 1000)} m.`,
    };
  }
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

/** Nearest OSM building=* under CPCB 300 m (independent of H when OB is nearer). */
export function gateFromOsmBuildingsOnly(live, cfg = HABITATION_SETBACK) {
  const regulatory = cfg.regulatoryKm ?? 0.3;
  let best = null;
  for (const b of asList(live?.osm?.buildings).concat(asList(live?.buildings?.osm))) {
    const d = Number.isFinite(b.d) ? b.d : null;
    if (d == null || !Number.isFinite(d)) continue;
    if (best == null || d < best) best = d;
  }
  if (best == null || best >= regulatory) return null;
  return {
    ok: false,
    kind: 'setback',
    status: 'fail',
    severity: 'critical',
    basis: 'building',
    km: best,
    text: `OSM building=* ${best.toFixed(3)} km — below CPCB March 2022 fail line of ${Math.round(regulatory * 1000)} m.`,
    source: 'osm_building',
  };
}

/** Legacy single-layer Open Buildings banding when loader snapshot is absent. */
function gateFromLegacyOpenBuildingsH(H) {
  if (H?.basis !== 'open_buildings' || !Number.isFinite(H.km)) return null;
  const d = H.km;
  const m = d * 1000;
  if (m < 250) {
    return {
      ok: false, kind: 'setback', status: 'fail', severity: 'critical', basis: 'open_buildings', km: d,
      text: `Mapped habitation ${d.toFixed(2)} km (Google Open Buildings footprint) — within 250 m Open Buildings setback (fail).`,
    };
  }
  if (m < 350) {
    return {
      ok: null, kind: 'setback', status: 'review', severity: 'material', basis: 'open_buildings', km: d,
      text: `Mapped habitation ${d.toFixed(3)} km (Google Open Buildings footprint) — 250–350 m band; measure on site.`,
    };
  }
  return {
    ok: true, kind: 'setback', status: 'pass', severity: null, basis: 'open_buildings', km: d,
    text: `Mapped habitation ${d.toFixed(2)} km (Google Open Buildings footprint); beyond 350 m Open Buildings band and CPCB dwelling lines.`,
  };
}

/**
 * All habitation distance candidates (nearest-first after sort). Does not early-return on Open Buildings clear/pending.
 */
export function gatherHabitationCandidates(pt, live = {}) {
  if (!pt) return [];
  const candidates = [];
  const obSnap = live.buildings?.setback;
  const loaderSnapPresent = obSnap != null;

  const osmBuildings = asList(live.osm?.buildings)
    .concat(asList(live.buildings?.osm))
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
    if (r.basis === 'habitation_grid' || r.basis === 'building_cluster') continue;
    if (!Number.isFinite(r.d) && !Number.isFinite(r.km)) continue;
    const d = Number.isFinite(r.d) ? r.d : r.km;
    candidates.push({
      km: +d.toFixed(3), basis: 'residential', name: r.name || 'Residential area',
      kind: r.kind || 'residential', step: r.step || 'live', source: 'OSM landuse=residential',
    });
  }

  if (loaderSnapPresent && Number.isFinite(obSnap.km)) {
    candidates.push({
      km: +obSnap.km.toFixed(3), basis: 'open_buildings',
      name: 'Open Buildings 50 m grid',
      kind: 'open_buildings', step: 'snapshot',
      source: 'Google Open Buildings 50 m occupancy',
      confidence: BUILDINGS_MIN_CONFIDENCE ?? 0.75,
    });
  } else if (!loaderSnapPresent) {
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

  const placeTags = /^(city|town|village|hamlet|suburb|neighbourhood|isolated_dwelling)$/;
  const placeRows = [
    ...asList(live.osm?.villages),
    ...asList(live.osm?.places),
  ].filter(p => Number.isFinite(p.d) && placeTags.test(p.kind || p.place || ''));
  for (const place of placeRows) {
    candidates.push({
      km: +place.d.toFixed(3), basis: 'place', name: place.name || 'Settlement',
      kind: place.kind || place.place || 'place', step: place.step || 'live',
      source: 'OSM place node',
    });
  }

  candidates.sort((a, b) => a.km - b.km);
  return candidates;
}

function dwellingGatesFromLive(pt, live, cfg, { skipOpenBuildings = false } = {}) {
  if (!pt) return [];
  const gates = [];
  for (const c of gatherHabitationCandidates(pt, live)) {
    if (skipOpenBuildings && c.basis === 'open_buildings') continue;
    if (c.basis === 'open_buildings') {
      const g = gateFromLegacyOpenBuildingsH(c);
      if (g) gates.push(g);
    } else {
      const g = gateFromDwellingH(c, cfg);
      if (g) gates.push(g);
    }
  }
  return gates;
}

/**
 * Pick nearest habitation distance with basis label.
 * Dwelling bases: OSM building, OSM residential, Google Open Buildings.
 * Place nodes are last resort (amber under 300 m, not fail).
 * @returns {{ km: number|null, basis: string|null, name?: string, kind?: string, source?: string }}
 */
export function habitationDistance(pt, live = {}) {
  if (!pt) return { km: null, basis: null };

  const candidates = gatherHabitationCandidates(pt, live);
  if (candidates.length) return candidates[0];

  const obSnap = live.buildings?.setback;
  if (obSnap?.pending === true || obSnap?.status === 'pending') {
    return {
      km: Number.isFinite(obSnap.km) ? +obSnap.km.toFixed(3) : null,
      basis: 'open_buildings',
      name: 'Open Buildings 50 m grid',
      pending: true,
      source: 'Google Open Buildings 50 m occupancy',
    };
  }
  if (live.osm?.parts?.places?.ok === false || live.err?.osm) return { km: null, basis: null, step: 'missing' };
  if (obSnap?.status === 'pass' || live.buildings?.pending === true) {
    return {
      km: null,
      basis: 'open_buildings',
      name: 'Open Buildings 50 m grid',
      openBuildingsClear: obSnap?.status === 'pass',
      pending: live.buildings?.pending === true && !obSnap,
      source: 'Google Open Buildings 50 m occupancy',
    };
  }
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
 * Open Buildings: use loader snapshot when present. OSM / watercourse may only make stricter.
 */
export function setbackGate(H, cfg = HABITATION_SETBACK, field, live = null) {
  const advisory = cfg.advisoryKm ?? cfg.km ?? 1.5;
  const regulatory = cfg.regulatoryKm ?? 0.3;
  const waterKm = cfg.watercourseKm ?? 0.1;
  const d = H?.km;
  const basis = H?.basis;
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

  const liveBag = live && typeof live === 'object' ? live : {};
  const pt = liveBag.pt || null;
  const ww = liveBag.osm || liveBag.water || liveBag.wells
    ? nearestWellOrWatercourseKm(liveBag)
    : (Number.isFinite(H?.watercourseKm) ? H.watercourseKm : null);
  const waterGate = Number.isFinite(ww) && ww < waterKm
    ? {
      ok: false, kind: 'setback', status: 'fail', severity: 'critical',
      watercourseKm: ww, km: ww,
      text: `Well / water course ${ww.toFixed(2)} km — below CPCB March 2022 fail line of ${Math.round(waterKm * 1000)} m.`,
    }
    : null;

  const obGate = gateFromOpenBuildingsLoadState(liveBag);
  const hasLoaderSnap = liveBag.buildings?.setback != null;
  const osmBuildingGate = gateFromOsmBuildingsOnly(liveBag, cfg);
  const sourceGates = dwellingGatesFromLive(pt, liveBag, cfg, { skipOpenBuildings: hasLoaderSnap });
  const legacyObGate = !hasLoaderSnap && !pt ? gateFromLegacyOpenBuildingsH(H) : null;

  const merged = mergeSetbackGates(waterGate, osmBuildingGate, obGate, ...sourceGates, legacyObGate);

  if (merged.status !== 'pending' || obGate || sourceGates.length || legacyObGate) return merged;

  if (d == null) {
    return { ok: null, kind: 'setback', status: 'pending', severity: null, text: 'Habitation / setback verification pending.', advisoryKm: advisory };
  }

  const dwellOnly = gateFromDwellingH(H, cfg);
  if (dwellOnly) return dwellOnly;

  return merged;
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