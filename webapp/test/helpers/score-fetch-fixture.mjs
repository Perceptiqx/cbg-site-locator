/** Minimal static fetches so jsdom score boots without mandal `/api/place` or live tiles. */
export const TEST_MANDAL_FEATURE = {
  type: 'Feature',
  properties: { name: 'Test', state: 'Telangana' },
  geometry: {
    type: 'Polygon',
    coordinates: [[[77, 12], [85, 12], [85, 20], [77, 20], [77, 12]]],
  },
};

export const TEST_MANDAL_TILE = {
  type: 'FeatureCollection',
  features: [TEST_MANDAL_FEATURE],
};

export const TEST_GW_CATEGORY_PACK = {
  asOf: 2025,
  source: 'test-fixture',
  source_url: '',
  units: [{
    mandal: 'Test',
    state: 'Telangana',
    district: 'Test',
    category: 'safe',
    listed: true,
    match: 'exact',
  }],
};

export const TEST_GW_WELLS_SNAPSHOT = { asOf: '2026-01-01', stations: [] };

export const TEST_MANDAL_INDEX = { version: 1, tileDeg: 0.25, tiles: [] };

export function scoreFixtureResponse(url) {
  const u = String(url);
  if (u.includes('gw_category_ap_tg.json')) return Response.json(TEST_GW_CATEGORY_PACK);
  if (u.includes('grids/mandals/index.json')) return Response.json(TEST_MANDAL_INDEX);
  if (u.includes('grids/mandals/') && u.endsWith('.json')) return Response.json(TEST_MANDAL_TILE);
  if (u.includes('snapshots/gw_wells_ap_tg.json')) return Response.json(TEST_GW_WELLS_SNAPSHOT);
  if (u.includes('mandals_ap_tg')) return Response.json(TEST_MANDAL_TILE);
  return null;
}

export function withScoreFixtures(handler) {
  return async (url, opts) => {
    const fixed = scoreFixtureResponse(url);
    if (fixed) return fixed;
    return handler(url, opts);
  };
}