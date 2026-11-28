// Land cover around a point from the Esri / Impact Observatory Sentinel-2 10 m annual land cover (latest year).
// GET /api/landcover?lat=..&lon=..
import { json, fail, fetchJSON, pointFrom, circleRing } from './_lib/util.js';

const SVC = 'https://ic.imagery1.arcgis.com/arcgis/rest/services/Sentinel2_10m_LandCover/ImageServer';
export const CLASSES = { 1: 'Water', 2: 'Trees', 4: 'Flooded vegetation', 5: 'Crops', 7: 'Built area', 8: 'Bare ground', 9: 'Snow/ice', 10: 'Clouds', 11: 'Rangeland' };
const RADII = [{ r: 5, px: 20 }, { r: 25, px: 50 }, { r: 50, px: 100 }]; // pixel size in Web Mercator metres

async function histogram(pt, r, px) {
  const body = new URLSearchParams({
    geometry: JSON.stringify({ rings: [circleRing(pt, r)], spatialReference: { wkid: 4326 } }),
    geometryType: 'esriGeometryPolygon',
    pixelSize: JSON.stringify({ x: px, y: px, spatialReference: { wkid: 3857 } }),
    f: 'json',
  });
  const d = await fetchJSON(`${SVC}/computeHistograms`, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } }, 30000);
  const counts = d.histograms?.[0]?.counts;
  if (!counts) throw new Error(d.error?.message || 'No histogram returned');
  // Mercator pixels shrink on the ground by cos(lat).
  const haPerPx = (px * Math.cos((pt[1] * Math.PI) / 180)) ** 2 / 10000;
  const classes = {};
  counts.forEach((n, v) => { if (n && CLASSES[v]) classes[CLASSES[v]] = Math.round(n * haPerPx); });
  const total = Object.values(classes).reduce((a, b) => a + b, 0);
  return { radius_km: r, total_ha: total, ha: classes };
}

async function pointClass(pt) {
  const q = new URLSearchParams({
    geometry: JSON.stringify({ x: pt[0], y: pt[1], spatialReference: { wkid: 4326 } }),
    geometryType: 'esriGeometryPoint', returnGeometry: 'false', returnCatalogItems: 'false', f: 'json',
  });
  const d = await fetchJSON(`${SVC}/identify?${q}`, {}, 15000);
  const v = parseInt(d.value, 10);
  return CLASSES[v] || null;
}

async function latestYear() {
  const q = new URLSearchParams({ where: '1=1', outFields: 'Year', orderByFields: 'Year DESC', resultRecordCount: '1', returnGeometry: 'false', f: 'json' });
  const d = await fetchJSON(`${SVC}/query?${q}`, {}, 15000);
  return d.features?.[0]?.attributes?.Year ?? null;
}

export async function GET(request) {
  const pt = pointFrom(request.url);
  if (!pt) return fail('lat and lon are required');
  const [rings, atPoint, year] = await Promise.all([
    Promise.allSettled(RADII.map(({ r, px }) => histogram(pt, r, px))),
    pointClass(pt).catch(() => null),
    latestYear().catch(() => null),
  ]);
  const ok = rings.filter(x => x.status === 'fulfilled').map(x => x.value);
  if (!ok.length) return fail(`Land cover service failed: ${rings[0].reason?.message}`, 502);
  return json({
    source: 'Esri / Impact Observatory / Microsoft, Sentinel-2 10 m annual land cover',
    source_url: SVC, year, at_point: atPoint, rings: ok,
  }, { cache: 86400 });
}
