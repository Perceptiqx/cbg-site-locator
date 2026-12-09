/**
 * Model 8.6 — load Overture tiled layers (places, settlements, overture_roads)
 * and merge industry leads with 250 m dedupe.
 */
import { km } from './util.js';
import { loadTilesNear } from './tiles.js';
import { dedupeIndustryLeads, habitationFromOverture, overtureRoadAccess } from '../../shared/overture-habitation.js';

const INDUSTRIAL_CAT = /industrial|factory|manufactur|warehouse|plant|mill|workshop|works|quarry|mine|power|fuel|chemical|food|dairy|sugar|oil/i;

export async function loadOvertureNear(pt, { radiusKm = 12 } = {}) {
  const [places, settlements, roads] = await Promise.all([
    loadTilesNear('places', pt[0], pt[1], radiusKm),
    loadTilesNear('settlements', pt[0], pt[1], radiusKm),
    loadTilesNear('overture_roads', pt[0], pt[1], Math.max(radiusKm, 8)),
  ]);

  const placeRows = (places.features || []).map(f => {
    const p = f.properties || {};
    const at = f.geometry?.coordinates;
    if (!at) return null;
    const d = km(pt, at);
    return {
      id: p.id, name: p.name, category: p.category, kind: p.kind || 'place',
      at, d: +d.toFixed(2), source: p.source || 'Overture places', step: p.step || 'snapshot',
    };
  }).filter(Boolean).sort((a, b) => a.d - b.d);

  const settlementRows = (settlements.features || []).map(f => {
    const p = f.properties || {};
    return {
      ...p,
      geometry: p.polygon || f.geometry,
      point: f.geometry,
      lon: f.geometry?.coordinates?.[0],
      lat: f.geometry?.coordinates?.[1],
    };
  });

  const roadRows = (roads.features || []).map(f => {
    const p = f.properties || {};
    const at = f.geometry?.type === 'Point' ? f.geometry.coordinates
      : (f.geometry?.coordinates?.[0] || null);
    if (!at || !Array.isArray(at) || !Number.isFinite(at[0])) return null;
    // For LineString take nearest vertex approx via centroid property _lon/_lat fallback
    const c = f.geometry?.type === 'LineString'
      ? f.geometry.coordinates[Math.floor(f.geometry.coordinates.length / 2)]
      : at;
    const d = km(pt, c);
    return {
      id: p.id, class: p.class || p.highway, highway: p.highway || p.class,
      surface: p.surface, at: c, d: +d.toFixed(2),
      source: p.source || 'Overture roads', step: p.step || 'snapshot',
    };
  }).filter(Boolean).sort((a, b) => a.d - b.d);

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

  return {
    places: placeRows,
    settlements: settlementRows,
    overture_roads: roadRows,
    industryLeads,
    habitation: habitationFromOverture(pt, settlementRows),
    roadAccess: overtureRoadAccess(roadRows),
    step: settlements.step === 'missing' && places.step === 'missing' ? 'missing' : 'snapshot',
    ms: (places.ms || 0) + (settlements.ms || 0) + (roads.ms || 0),
    source: places.source || settlements.source || 'Overture Maps',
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
