/**
 * Playwright routes: replay golden fixture live payloads as /api/* responses.
 */
import { loadFixture } from '../../test/golden/load-fixture.js';

/** Node loadFixture attaches Napier grid + GW snapshot shape like pr-t1-trust. */
export function loadGoldenFixture(id) {
  return loadFixture(id);
}

export async function installGoldenFixtureRoutes(page, fixture) {
  const live = fixture.live || {};
  const ob = live.buildings?.setback
    ? { ...live.buildings, settled: true, ready: true }
    : (live.openBuildings?.length || fixture.setbackKm != null)
      ? {
        settled: true,
        ready: true,
        openBuildings: live.openBuildings || [],
        setback: {
          status: 'pass',
          km: fixture.setbackKm ?? live.openBuildings?.[0]?.d ?? null,
          pending: false,
          coverageComplete: true,
        },
      }
      : null;
  await page.addInitScript((bag) => {
    try {
      sessionStorage.setItem('__cbg_golden_replay', '1');
      sessionStorage.setItem('__cbg_golden_live_bag', JSON.stringify(bag));
    } catch { /* */ }
  }, { live, buildings: ob });
  await page.route('**/data/grids/buildings/**', (route) =>
    route.fulfill({ status: 404, contentType: 'text/plain', body: 'fixture replay' }),
  );
  await page.route('**/api/**', async (route) => {
    const u = route.request().url();
    const json = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (u.includes('/api/place') && !u.includes('kind=mandal')) return json(live.place);
    if (u.includes('/api/place') && u.includes('kind=mandal')) {
      return json({ mandal: live.place?.mandal, district: live.place?.district, state: live.place?.state, category: live.gw?.category || 'Safe' });
    }
    if (u.includes('/api/groundwater')) return json(live.gw);
    if (u.includes('/api/osm')) return json(live.osm);
    if (u.includes('/api/landcover')) {
      const kind = new URL(u).searchParams.get('kind');
      if (kind === 'flood') return json(live.flood || {});
      if (kind === 'rain') return json({ mean: 900, et0: 4.5, ok: true });
      return json(live.land || {});
    }
    if (u.includes('/api/research')) return route.fulfill({ status: 403, body: JSON.stringify({ error: 'skipped in e2e' }) });
    return route.continue();
  });
}

export async function killLiveSourceRoutes(page, errKey) {
  await page.route('**/api/**', async (route) => {
    const u = route.request().url();
    const kill = (
      (errKey === 'place' && u.includes('/api/place'))
      || (errKey === 'gw' && u.includes('/api/groundwater'))
      || (errKey === 'land' && u.includes('/api/landcover') && !u.includes('kind=flood') && !u.includes('kind=rain'))
      || (errKey === 'osm' && u.includes('/api/osm'))
      || (errKey === 'flood' && u.includes('kind=flood'))
      || (errKey === 'rain' && u.includes('kind=rain'))
    );
    if (kill) {
      return route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: `${errKey} disabled for test` }) });
    }
    return route.continue();
  });
}

/** Block open-buildings static tile fetches (kill-switch buildings). */
export async function killBuildingsRoutes(page) {
  await page.route('**/data/grids/buildings/**', (route) =>
    route.fulfill({ status: 404, contentType: 'text/plain', body: 'off' }),
  );
}