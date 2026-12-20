import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';
import fs from 'node:fs/promises';

let livestock;

before(async () => {
  await build({
    logLevel: 'silent',
    cacheDir: 'test/.vite-cache-livestock',
    build: { ssr: 'src/live/livestock.js', outDir: 'test/.runtime-livestock', emptyOutDir: true },
    ssr: { noExternal: true },
  });
  livestock = await import('./.runtime-livestock/livestock.js');
});

after(async () => {
  await fs.rm(new URL('./.runtime-livestock', import.meta.url), { recursive: true, force: true });
  await fs.rm(new URL('./.vite-cache-livestock', import.meta.url), { recursive: true, force: true });
});

const okBody = {
  source: 'fixture',
  fetched: '2026-12-20T00:00:00.000Z',
  parts: { livestock: { ok: true, radiusKm: 50 } },
  livestock: [],
  livestockCount: 0,
};

test('livestockAround recovers when the first two /api/osm livestock replies are 502', async () => {
  livestock.clearLivestockCache();
  const urls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    if (urls.length < 3) {
      return Response.json({ error: 'All OSM parts unavailable: provider busy, retry' }, { status: 502 });
    }
    return Response.json(okBody);
  };
  try {
    const out = await livestock.livestockAround([80.24327, 16.88711]);
    assert.equal(urls.length, 3, 'livestock keeps retrying a 502 until a later reply succeeds');
    assert.ok(urls.every(u => u.includes('parts=livestock')));
    assert.equal(out.count, 0);
    assert.equal(out.parts.livestock.ok, true);
  } finally {
    globalThis.fetch = original;
    livestock.clearLivestockCache();
  }
});

test('livestockAround keeps retrying past two 502s until Overpass recovers', async () => {
  livestock.clearLivestockCache();
  const urls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    if (urls.length < 5) {
      return Response.json({ error: 'All OSM parts unavailable: provider busy, retry' }, { status: 502 });
    }
    return Response.json(okBody);
  };
  try {
    const out = await livestock.livestockAround([80.24327, 16.88711]);
    assert.equal(urls.length, 5, 'a busy Overpass window longer than two retries must still recover');
    assert.equal(out.parts.livestock.ok, true);
  } finally {
    globalThis.fetch = original;
    livestock.clearLivestockCache();
  }
});

test('livestockAround stops retrying when the source-check signal aborts', async () => {
  livestock.clearLivestockCache();
  const original = globalThis.fetch;
  const ctl = new AbortController();
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) ctl.abort(new DOMException('Source check timed out', 'TimeoutError'));
    return Response.json({ error: 'All OSM parts unavailable: provider busy, retry' }, { status: 502 });
  };
  try {
    await assert.rejects(() => livestock.livestockAround([80.24327, 16.88711], { signal: ctl.signal }));
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
    livestock.clearLivestockCache();
  }
});
