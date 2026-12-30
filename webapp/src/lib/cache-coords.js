/**
 * Lat/lon query params for the live API. Five decimals (about 1 m) keep every server-side distance
 * measured from the pin itself, while repeat loads of one pin still share an edge-cache entry.
 */
export function cacheCoordParams(pt, extra = {}) {
  const [lon, lat] = pt;
  return {
    lat: Number(lat).toFixed(5),
    lon: Number(lon).toFixed(5),
    ...extra,
  };
}

/**
 * Land cover still asks for the centre of a 0.01° cell. Its raster has ~200 m cells laid out around the
 * requested point, so centring it on the pin puts the pin on a cell corner and the class read there is unstable.
 */
export function landCoverCoordParams([lon, lat]) {
  const cell = n => (Math.round(Number(n) * 100) / 100).toFixed(2);
  return { lat: cell(lat), lon: cell(lon) };
}
