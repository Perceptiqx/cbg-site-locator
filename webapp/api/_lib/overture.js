/**
 * Model 8.6 — load Overture tiled layers (places, habitation).
 * Roads come from OSM snapshot tiles, not Overture.
 */
import { km } from './util.js';
import { loadTilesNear, loadTileIndex, tilesForPoint } from './tiles.js';
import { dedupeIndustryLeads, habitationFromGrid } from '../../shared/overture-habitation.js';

const INDUSTRIAL_CAT = /industrial|factory|manufactur|warehouse|plant|mill|workshop|works|quarry|mine|power|fuel|chemical|food|dairy|sugar|oil|poultry|cold.?stor|flour|rice/i;

const NO_TILES = { features: [], step: 'missing', ms: 0 };

/** `habitation: false` skips the 100 m building grid (tens of thousands of cells) for callers that only need places. */
export async function loadOvertureNear(pt, { radiusKm = 12, habitation: withHabitation = true } = {}) {
  const [places, habitation, settlements] = await Promise.all([
    loadTilesNear('places', pt[0], pt[1], radiusKm),
    withHabitation ? loadTilesNear('habitation', pt[0], pt[1], radiusKm) : NO_TILES,
    // Legacy Madhira seed settlements — used only if habitation tiles missing.
    withHabitation ? loadTilesNear('settlements', pt[0], pt[1], radiusKm) : NO_TILES,
  ]);

  const placeRows = (places.features || []).map(f => {
    const p = f.properties || {};
    const at = f.geometry?.coordinates;
    if (!at) return null;
    const d = km(pt, at);
    return {
      id: p.id, name: p.name, category: p.category, kind: p.kind || 'place',
      place: p.place || p.category || 'place',
      at, d: +d.toFixed(2), source: p.source || 'Overture places', step: p.step || 'snapshot',
    };
  }).filter(Boolean).sort((a, b) => a.d - b.d);

  const habitFeatures = (habitation.features?.length ? habitation.features : settlements.features) || [];
  const habitRows = habitFeatures.map(f => {
    const p = f.properties || {};
    return {
      ...p,
      geometry: f.geometry,
      point: f.geometry?.type === 'Point' ? f.geometry : { type: 'Point', coordinates: f.geometry?.coordinates },
      lon: f.geometry?.coordinates?.[0],
      lat: f.geometry?.coordinates?.[1],
      buildingCount: p.buildingCount ?? p.n,
      cellM: p.cellM,
      step: p.step || 'snapshot',
      source: p.source || 'Overture 100 m habitation grid',
    };
  });

  const industryLeads = placeRows
    .filter(p => INDUSTRIAL_CAT.test(`${p.category || ''} ${p.name || ''}`))
    .map(p => ({
      id: `overture:${p.id}`,
      name: p.name,
      type: p.category || 'industrial',
      at: p.at,
      d: p.d,
      source: 'Overture places',
      sourceId: 'overture',
      step: 'snapshot',
    }));

  const habitPack = habitation.features?.length ? habitation : settlements;
  // Coverage must read the same whether or not the grid was loaded: an area with habitation
  // tiles but no listed places is a snapshot with zero leads, not a failed source.
  let covered = places.step !== 'missing' || habitPack.step !== 'missing';
  if (!covered && !withHabitation) {
    const known = new Set((await loadTileIndex())?.layers?.habitation?.tiles || []);
    covered = tilesForPoint(pt[0], pt[1], radiusKm).some(k => known.has(k));
  }
  return {
    places: placeRows,
    habitation: habitRows,
    settlements: habitRows, // alias for older callers
    overture_roads: [], // removed — use OSM roads tiles
    industryLeads,
    habitationNearest: habitationFromGrid(pt, habitRows),
    roadAccess: { km: null, step: 'missing', source: 'OSM road tiles' },
    step: covered ? 'snapshot' : 'missing',
    ms: (places.ms || 0) + (habitPack.ms || 0),
    source: places.source || habitPack.source || 'Overture Maps',
  };
}

/** Merge government + Overture + OSM industry leads; 250 m dedupe. */
export function mergeIndustryLeads(govRecords = [], overtureLeads = [], osmIndustries = [], radiusM = 250) {
  const mapped = [];
  for (const r of govRecords) {
    const at = r.point || r.at || (Number.isFinite(r.lon) ? [r.lon, r.lat] : null);
    if (!at) continue;
    mapped.push({
      id: r.id || `gov:${mapped.length}`,
      name: r.name || r.properties?.name || 'Industry',
      type: r.type || r.category || '',
      at,
      d: r.d,
      source: r.sourceId || r.source || 'government',
      sourceId: r.sourceId || 'government',
      step: r.step || 'live',
    });
  }
  for (const o of overtureLeads) mapped.push(o);
  for (const o of osmIndustries) {
    mapped.push({
      id: o.id || `osm:${mapped.length}`,
      name: o.name,
      type: o.type || '',
      at: o.at,
      d: o.d,
      source: 'OpenStreetMap',
      sourceId: 'osm',
      step: o.step || 'live',
    });
  }
  return dedupeIndustryLeads(mapped, radiusM);
}
