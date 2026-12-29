/**
 * Playwright: replay recorded /api/* responses only. Open Buildings tiles load from the built app.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFixture } from '../../test/golden/load-fixture.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPLAY_DIR = path.join(HERE, '../../test/golden/fixtures/api-replay');

export function loadGoldenFixture(id) {
  return loadFixture(id);
}

function loadReplay(id) {
  const p = path.join(REPLAY_DIR, `${id}.json`);
  if (!fs.existsSync(p)) {
    throw new Error(`Missing api-replay for ${id} — run: cd webapp && node scripts/record-golden-api-replay.mjs`);
  }
  const data = JSON.parse(fs.readFileSync(p, 'utf8'));
  const map = new Map();
  for (const e of data.entries || []) {
    map.set(normalizeStoredReplayKey(e.k), { status: e.status ?? 200, body: e.body });
  }
  map.set('POST /api/routes', map.get('POST /api/routes') || { status: 200, body: { routes: [], checked_at: data.recordedAt } });
  map.set('GET /api/research-session', { status: 200, body: { unlocked: false } });
  return map;
}

function requestKey(method, url) {
  const u = new URL(url);
  if (u.pathname.endsWith('/api/osm')) {
    const parts = u.searchParams.get('parts');
    if (parts) u.searchParams.set('parts', parts.split(',').map((p) => p.trim()).filter(Boolean).sort().join(','));
  }
  const q = [...u.searchParams.entries()].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const qs = q.map(([k, v]) => `${k}=${v}`).join('&');
  return `${method} ${u.pathname}${qs ? `?${qs}` : ''}`;
}

function normalizeStoredReplayKey(k) {
  const m = String(k).match(/^(GET|POST) (\/[^?]+)(\?.*)?$/);
  if (!m) return k;
  const u = new URL(`http://x${m[2]}${m[3] || ''}`);
  if (u.pathname.endsWith('/api/osm')) {
    const parts = u.searchParams.get('parts');
    if (parts) u.searchParams.set('parts', parts.split(',').map((p) => p.trim()).filter(Boolean).sort().join(','));
  }
  const q = [...u.searchParams.entries()].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const qs = q.map(([kv, v]) => `${kv}=${v}`).join('&');
  return `${m[1]} ${u.pathname}${qs ? `?${qs}` : ''}`;
}

function findReplay(replay, method, url) {
  const k = requestKey(method, url);
  if (replay.has(k)) return replay.get(k);
  if (method === 'POST' && url.includes('/api/refresh')) {
    return { status: 200, body: { ok: true, skipped: true } };
  }
  if (method === 'GET' && url.includes('/api/refresh')) {
    return {
      status: 200,
      body: {
        refreshed_at: '2020-01-01T00:00:00.000Z',
        sources: [{ id: 'gobardhan', status: 'updated', records: 0 }],
        layers: {},
      },
    };
  }
  return null;
}

export async function installGoldenFixtureRoutes(page, fixtureId) {
  const replay = loadReplay(fixtureId);
  const unhandled = [];

  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const k = requestKey(req.method(), req.url());
    const hit = findReplay(replay, req.method(), req.url());
    if (req.url().includes('/api/research')) {
      return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'skipped in parity e2e' }) });
    }
    if (!hit) {
      unhandled.push(k);
      return route.fulfill({
        status: 599,
        contentType: 'application/json',
        body: JSON.stringify({ error: `unrecorded api in parity test: ${k}` }),
      });
    }
    return route.fulfill({
      status: hit.status,
      contentType: 'application/json',
      body: JSON.stringify(hit.body),
    });
  });

  page.on('close', () => {
    if (unhandled.length) {
      console.error('Unhandled API calls:', [...new Set(unhandled)]);
    }
  });

  return {
    assertNoUnhandled() {
      const unique = [...new Set(unhandled)];
      if (unique.length) {
        throw new Error(`Unrecorded /api/ calls: ${unique.join('; ')} — re-run record-golden-api-replay.mjs`);
      }
    },
  };
}

export async function killLiveSourceRoutes(page, errKey) {
  await page.route('**/*', async (route) => {
    const u = route.request().url();
    const kill = (
      (errKey === 'place' && u.includes('/api/place'))
      || ((errKey === 'gw' || errKey === 'gwCategory') && u.includes('/api/groundwater'))
      || (errKey === 'gwWellsSnap' && u.includes('gw_wells_ap_tg.json'))
      || (errKey === 'land' && u.includes('/api/landcover') && !u.includes('kind=flood') && !u.includes('kind=rain'))
      || (errKey === 'osm' && u.includes('/api/osm'))
      || (errKey === 'flood' && (u.includes('kind=flood') || u.includes('/api/flood')))
      || (errKey === 'rain' && u.includes('kind=rain'))
      || (errKey === 'soil' && u.includes('/api/soil'))
      || (errKey === 'livestock' && u.includes('/api/osm') && u.includes('parts=livestock'))
      || (errKey === 'livestock' && u.includes('/api/livestock'))
      || (errKey === 'utilities' && u.includes('/api/utilities'))
      || (errKey === 'industries' && u.includes('/api/industries'))
      || (errKey === 'routes' && u.includes('/api/routes'))
      || (errKey === 'napierGrid' && /\/data\/napier\//.test(u))
    );
    if (kill) {
      const isJson = !u.includes('napier') && !u.includes('.json');
      return route.fulfill({
        status: 502,
        contentType: isJson ? 'application/json' : 'text/plain',
        body: isJson ? JSON.stringify({ error: `${errKey} disabled for test` }) : 'disabled for test',
      });
    }
    return route.continue();
  });
}

export async function killBuildingsRoutes(page) {
  await page.route('**/data/grids/buildings/**', (route) =>
    route.fulfill({ status: 404, contentType: 'text/plain', body: 'off' }),
  );
}