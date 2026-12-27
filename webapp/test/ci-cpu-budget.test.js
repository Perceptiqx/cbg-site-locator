/** Hosting CPU guard: what the CDN may hold, what must never be held, and what a push may trigger. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { json, fail, isFailedResponse, CACHE_7D, CACHE_PARTIAL } from '../api/_lib/util.js';
import { snapshotRecords, GET as industries } from '../api/industries.js';
import { loadOvertureNear } from '../api/_lib/overture.js';
import { GET as osm, _test as osmTest } from '../api/osm.js';
import { GET as refreshGET } from '../api/refresh.js';
import { needsBuild } from '../scripts/vercel-ignore-build.mjs';
import { setApiicTestFetch } from '../api/_lib/apiic-fetch.js';

const cc = r => r.headers.get('cache-control');
const PIN = 'lat=16.88&lon=80.25';
async function withFetch(fn, body) {
  const real = globalThis.fetch;
  globalThis.fetch = fn;
  try { return await body(); } finally { globalThis.fetch = real; }
}
const offline = async () => { throw new Error('offline'); };

test('a partial answer is held at the CDN only when the route opts in, and still says partial', async () => {
  const d = { partial: true, sources: [{ status: 'updated' }, { status: 'unavailable' }] };
  assert.equal(cc(json(d, { cache: CACHE_7D })), 'no-store');
  const r = json(d, { partialCache: CACHE_PARTIAL });
  assert.match(cc(r), /max-age=0, must-revalidate, s-maxage=600$/);
  assert.equal((await r.json()).partial, true);
});

test('errors and total failures are never cached, even with the opt-in', () => {
  const opt = { cache: CACHE_7D, partialCache: CACHE_PARTIAL };
  assert.equal(cc(json({ error: 'x', partial: true }, opt)), 'no-store');
  assert.equal(cc(json({ partial: true, parts: { a: { ok: false }, b: { ok: false } } }, opt)), 'no-store');
  assert.equal(cc(json({ partial: true, sources: [{ status: 'unavailable' }] }, opt)), 'no-store');
  assert.equal(cc(json({ partial: true, stations: [] }, { ...opt, status: 502 })), 'no-store');
  assert.equal(cc(fail('x', 502)), 'no-store');
  assert.equal(isFailedResponse({ partial: true, parts: { a: { ok: true }, b: { ok: false } } }), false);
});

test('OSM: the query the app sends is cacheable, a forced retry is not', async () => {
  osmTest.reset();
  await withFetch(offline, async () => {
    const url = `https://local/api/osm?${PIN}&parts=power,places,industry,water,roads`;
    const r = await osm(new Request(url)), d = await r.json();
    assert.equal(d.partial, false);
    assert.match(cc(r), /s-maxage=604800/);
    assert.equal(cc(await osm(new Request(url + '&refresh=1'))), 'no-store');
  });
  osmTest.reset();
});

test('industries: partial answer is shared for ten minutes, a forced retry is not stored', async () => {
  await withFetch(offline, async () => {
    const url = `https://local/api/industries?${PIN}&r=25`;
    const r = await industries(new Request(url)), d = await r.json();
    assert.equal(d.partial, true);
    assert.match(cc(r), /s-maxage=600$/);
    assert.equal(cc(await industries(new Request(url + '&refresh=1'))), 'no-store');
  });
});

test('utilities: the bundled stand-in for a dead live source is not held for a day', async () => {
  setApiicTestFetch(() => { throw new Error('offline'); });
  try {
    const r = await industries(new Request(`https://local/api/industries?${PIN}&r=25&kind=utilities`));
    assert.equal((await r.json()).step, 'snapshot');
    assert.match(cc(r), /s-maxage=600\b/);
  } finally {
    setApiicTestFetch(null);
  }
});

test('industries: bundled records are normalised once and callers cannot alter the shared copy', () => {
  const a = snapshotRecords(), n = a.length;
  a.push({ id: 'intruder' });
  const b = snapshotRecords();
  assert.equal(b.length, n);
  assert.equal(b[0], a[0]);
});

test('skipping the habitation grid changes neither the leads nor the coverage status', async () => {
  for (const pt of [[80.2495, 16.8834], [78.9, 17.65], [81.2, 16.62], [72.0, 25.0]]) {
    const full = await loadOvertureNear(pt, { radiusKm: 25 });
    const lean = await loadOvertureNear(pt, { radiusKm: 25, habitation: false });
    assert.deepEqual(lean.industryLeads, full.industryLeads);
    assert.equal(lean.step, full.step, String(pt));
  }
});

test('start-up refresh is not cached when every source fails, and the info GET still works', async () => {
  await withFetch(offline, async () => {
    const r = await refreshGET(new Request('https://local/api/refresh?snapshot=1'));
    assert.equal(cc(r), 'no-store');
  });
  assert.equal((await (await refreshGET(new Request('https://local/api/refresh'))).json()).privateEndpoints, false);
  assert.match(fs.readFileSync(new URL('../src/public-snapshot.js', import.meta.url), 'utf8'), /fetch\('api\/refresh\?snapshot=1'\)/);
});

test('build step skips only what cannot reach users', () => {
  assert.equal(needsBuild(['webapp/e2e/smoke.spec.js', 'AGENTS.md', '.github/workflows/x.yml']), false);
  assert.equal(needsBuild(['webapp/test/a.test.js', 'webapp/src/main.js']), true);
  assert.equal(needsBuild(['webapp/public/data/x.json']), true);
  assert.equal(needsBuild(['webapp/package-lock.json']), true);
  assert.equal(needsBuild([]), true);
});

test('CI: one trigger, and the hosted preview is used only behind the label', () => {
  const y = fs.readFileSync(new URL('../../.github/workflows/ui94-smoke.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(y, /^ {2}deployment_status:/m);
  const local = y.slice(y.indexOf('\n  local:'), y.indexOf('\n  live:')), live = y.slice(y.indexOf('\n  live:'));
  assert.match(local, /PREVIEW_URL: ''/);
  assert.doesNotMatch(local, /BYPASS_SECRET|steps\.preview/);
  assert.match(live, /if: contains\(github\.event\.pull_request\.labels\.\*\.name, 'ready-for-review'\)/);
});

test('OSM answer stays small: the homes grid once made it 37 MB near Vijayawada and 145 MB in Hyderabad', async () => {
  await withFetch(offline, async () => {
    for (const q of ['lat=16.71&lon=80.61', 'lat=17.40&lon=78.50']) {
      osmTest.reset();
      const body = await (await osm(new Request(`https://local/api/osm?${q}&parts=power,places,industry,water,roads`))).text();
      assert.ok(body.length < 250_000, `${q}: ${body.length} bytes`);
    }
  });
  osmTest.reset();
});

test('a site loads only nearby Napier tiles, and never misses a cell inside the radius', async () => {
  const { parentsNear, cellRoadKm } = await import('../src/napier-grid.js');
  const dir = new URL('../public/data/napier/', import.meta.url);
  const index = JSON.parse(fs.readFileSync(new URL('index.json', dir), 'utf8'));
  for (const pt of [[80.2495, 16.8834], [78.5, 17.4], [81.2, 16.62]]) {
    const near = new Set(parentsNear(pt, 30 / 1.35 + 5, index).map(p => p.parent));
    assert.ok(near.size <= 20, `${near.size} tiles`);
    for (const p of index.parents) {
      if (near.has(p.parent)) continue;
      const { cells } = JSON.parse(fs.readFileSync(new URL(`${p.parent}.json`, dir), 'utf8'));
      assert.ok(!cells.some(c => cellRoadKm(pt, c) <= 31), p.parent);
    }
  }
});

test('one raster call answers every land radius and rejects a half-empty raster', async () => {
  const { rasterAreas } = await import('../api/landcover.js');
  const W = 512, d = 50 / (111.32 * Math.cos(17 * Math.PI / 180)), g = { w: 80 - d, n: 17 + d, W, H: W, res: 2 * d / W, resY: 2 * d / W, data: new Array(W * W).fill(40) };
  const a = rasterAreas(g, [80, 17], [10, 25]);
  assert.ok(Math.abs(a[10][40] / (Math.PI * 100) - 1) < 0.02);
  assert.ok(Math.abs(a[25][40] / (Math.PI * 625) - 1) < 0.02);
  g.data.fill(null, 0, W * W / 2);
  assert.throws(() => rasterAreas(g, [80, 17], [10]), /Incomplete/);
});
