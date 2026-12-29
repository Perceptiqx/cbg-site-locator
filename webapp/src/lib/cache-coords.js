/** Round a WGS84 coordinate to 0.01° for CDN / memory cache keys. */
export function round01(n) {
  return Math.round(Number(n) * 100) / 100;
}

/** Query params that make live API URLs share an edge-cache entry at 0.01°. */
export function cacheCoordParams(pt, extra = {}) {
  const [lon, lat] = pt;
  return {
    lat: round01(lat).toFixed(2),
    lon: round01(lon).toFixed(2),
    ...extra,
  };
}
