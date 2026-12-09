/**
 * Model 8.6 — Habitation from Overture building clusters.
 * ≥ minCount buildings within radiusM → village polygon + village point.
 */

function haversineKm([lon1, lat1], [lon2, lat2]) {
  const R = 6371;
  const to = d => d * Math.PI / 180;
  const dLat = to(lat2 - lat1), dLon = to(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(to(lat1)) * Math.cos(to(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const R_EARTH = 6371000;

function destination(lon, lat, bearingDeg, distM) {
  const δ = distM / R_EARTH;
  const θ = bearingDeg * Math.PI / 180;
  const φ1 = lat * Math.PI / 180;
  const λ1 = lon * Math.PI / 180;
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return [(λ2 * 180 / Math.PI + 540) % 360 - 180, φ2 * 180 / Math.PI];
}

/** Grid-hash clustering: cells ~ radiusM, merge adjacent dense cells. */
export function clusterHabitation(buildings = [], { minCount = 10, radiusM = 150 } = {}) {
  if (!buildings.length) return [];
  const cellDeg = radiusM / 111320;
  const buckets = new Map();
  for (const b of buildings) {
    const lon = b.lon ?? b.coords?.[0] ?? b.geometry?.coordinates?.[0];
    const lat = b.lat ?? b.coords?.[1] ?? b.geometry?.coordinates?.[1];
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const ix = Math.floor(lon / cellDeg);
    const iy = Math.floor(lat / cellDeg);
    const key = `${ix}:${iy}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push({ lon, lat, area_m2: b.area_m2 ?? b.areaM2 ?? null, id: b.id });
  }

  const keys = [...buckets.keys()];
  const parent = new Map(keys.map(k => [k, k]));
  const find = k => (parent.get(k) === k ? k : parent.set(k, find(parent.get(k))).get(k));
  const unite = (a, b) => { const pa = find(a), pb = find(b); if (pa !== pb) parent.set(pa, pb); };

  for (const key of keys) {
    const [ix, iy] = key.split(':').map(Number);
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      const n = `${ix + dx}:${iy + dy}`;
      if (buckets.has(n)) unite(key, n);
    }
  }

  const groups = new Map();
  for (const key of keys) {
    const root = find(key);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(...buckets.get(key));
  }

  const villages = [];
  for (const pts of groups.values()) {
    if (pts.length < minCount) continue;
    let cx = pts.reduce((s, p) => s + p.lon, 0) / pts.length;
    let cy = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
    const core = pts.filter(p => haversineKm([cx, cy], [p.lon, p.lat]) * 1000 <= radiusM * 2.5);
    if (core.length < minCount) continue;
    cx = core.reduce((s, p) => s + p.lon, 0) / core.length;
    cy = core.reduce((s, p) => s + p.lat, 0) / core.length;
    const maxR = Math.max(radiusM, ...core.map(p => haversineKm([cx, cy], [p.lon, p.lat]) * 1000));
    const ring = [];
    for (let i = 0; i < 8; i++) ring.push(destination(cx, cy, i * 45, maxR));
    ring.push(ring[0]);
    villages.push({
      id: `habitation:${cx.toFixed(5)},${cy.toFixed(5)}`,
      name: `Building cluster (${core.length})`,
      kind: 'village',
      place: 'village',
      basis: 'building_cluster',
      buildingCount: core.length,
      lon: +cx.toFixed(6),
      lat: +cy.toFixed(6),
      geometry: { type: 'Polygon', coordinates: [ring] },
      point: { type: 'Point', coordinates: [+cx.toFixed(6), +cy.toFixed(6)] },
      step: 'snapshot',
      source: 'Overture buildings ≥10 within 150 m',
    });
  }
  return villages;
}

/** Nearest habitation from settlements tile rows. */
export function habitationFromOverture(pt, settlements = []) {
  let best = null;
  for (const v of settlements) {
    const c = v.point?.coordinates
      || (Number.isFinite(v.lon) ? [v.lon, v.lat] : null)
      || (v.geometry?.type === 'Point' ? v.geometry.coordinates : null)
      || (v.properties && Number.isFinite(v.properties.lon) ? [v.properties.lon, v.properties.lat] : null);
    if (!c) continue;
    let d;
    const geom = v.geometry?.type ? v.geometry : null;
    if (geom?.type === 'Polygon' && geom.coordinates?.[0]) {
      const ring = geom.coordinates[0];
      let min = Infinity;
      for (let i = 1; i < ring.length; i++) {
        const mid = [(ring[i - 1][0] + ring[i][0]) / 2, (ring[i - 1][1] + ring[i][1]) / 2];
        min = Math.min(min, haversineKm(pt, mid));
      }
      d = min;
    } else {
      d = haversineKm(pt, c);
    }
    if (!best || d < best.km) {
      best = {
        km: +d.toFixed(3),
        basis: 'building_cluster',
        name: v.name || v.properties?.name || 'Village cluster',
        kind: 'village',
        buildingCount: v.buildingCount ?? v.properties?.buildingCount,
        step: v.step || v.properties?.step || 'snapshot',
        source: v.source || v.properties?.source || 'Overture building cluster',
      };
    }
  }
  return best;
}

/** Dedupe industry leads within radiusM (default 250 m). Prefer government sources. */
export function dedupeIndustryLeads(leads = [], radiusM = 250) {
  const rank = (x) => {
    const s = String(x.source || x.sourceId || '').toLowerCase();
    if (/apiic|tgrac|ocmms|udyam/.test(s)) return 0;
    if (/overture/.test(s)) return 1;
    return 2;
  };
  const sorted = [...leads].sort((a, b) => rank(a) - rank(b) || (a.d ?? 0) - (b.d ?? 0));
  const kept = [];
  for (const lead of sorted) {
    const at = lead.at || lead.coords || (Number.isFinite(lead.lon) ? [lead.lon, lead.lat] : null);
    if (!at) { kept.push(lead); continue; }
    const dup = kept.find(k => {
      const kat = k.at || k.coords || (Number.isFinite(k.lon) ? [k.lon, k.lat] : null);
      return kat && haversineKm(at, kat) * 1000 <= radiusM;
    });
    if (!dup) kept.push({ ...lead, at, step: lead.step || 'live' });
  }
  return kept;
}

/** Road access from Overture class + surface. */
export function overtureRoadAccess(roads = [], classes = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary']) {
  const allowed = new Set(classes);
  const hits = roads.filter(r => {
    const cls = r.class || r.highway || r.properties?.class;
    const surface = r.surface || r.properties?.surface || '';
    const pavedOk = !surface || /paved|asphalt|concrete|chipseal/i.test(surface) || allowed.has(cls);
    return Number.isFinite(r.d) && allowed.has(cls) && pavedOk;
  });
  if (!hits.length) return { km: null, step: 'missing', source: 'Overture roads' };
  const best = hits.reduce((a, b) => (a.d < b.d ? a : b));
  return {
    km: best.d,
    class: best.class || best.highway,
    surface: best.surface || 'paved',
    step: best.step || 'snapshot',
    source: best.source || 'Overture transportation',
  };
}
