/**
 * Recorded api-replay fixtures: browser logs parts/sources; score must match Node replay (83 / 88).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';
import { installGoldenFixtureRoutes } from './helpers/golden-fixture-routes.js';

const REPLAY_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../test/golden/fixtures/api-replay');

function replayRoutesJson(fixtureId) {
  const data = JSON.parse(fs.readFileSync(path.join(REPLAY_DIR, `${fixtureId}.json`), 'utf8'));
  const body = data.entries.find((e) => e.k === 'POST /api/routes')?.body;
  return body ? JSON.stringify(body) : '';
}

const CASES = [
  { fixture: 'A', q: '16.875506,80.222448', score: 83 },
  { fixture: 'Kondapalli', q: '16.668135,80.544983', score: 88 },
];

function readDump(page) {
  return page.evaluate(() => {
    const A = window.__atlas?._lastScored;
    const parts = A?.score?.parts || {};
    const part100 = (k) => Math.round((parts[k]?.v ?? 0) * 100);
    const rows = [...document.querySelectorAll('.progress-sources span')].map((el) => ({
      label: el.textContent?.split(/\s{2,}/)[0]?.trim(),
      status: el.dataset.status,
    }));
    return {
      score: A?.score?.score != null ? Math.round(A.score.score) : null,
      parts: {
        economics: part100('economics'),
        offtake: part100('offtake'),
        feedstock: part100('feedstock'),
        water: part100('water'),
        power: part100('power'),
      },
      sources: rows,
      headline: document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim(),
      hasRoutes: !!window.__atlas?._lastLive?.routes?.routes?.length,
    };
  });
}

for (const c of CASES) {
  test(`${c.fixture}: recorded replay score ${c.score}`, async ({ page }) => {
    test.setTimeout(240_000);
    const routesJson = replayRoutesJson(c.fixture);
    await page.addInitScript((payload) => {
      window.__ATLAS_E2E = true;
      localStorage.setItem('publicSnapshot:v2', JSON.stringify({
        refreshed_at: new Date().toISOString(),
        sources: [{ id: 'gobardhan', status: 'updated' }],
      }));
      if (!payload) return;
      const routesBody = JSON.parse(payload);
      const orig = window.fetch.bind(window);
      window.fetch = async (url, init = {}) => {
        const href = typeof url === 'string' ? url : url.url;
        if (href.includes('api/routes') && String(init.method || 'GET').toUpperCase() === 'POST') {
          return new Response(JSON.stringify(routesBody), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return orig(url, init);
      };
    }, routesJson);
    const replay = await installGoldenFixtureRoutes(page, c.fixture);
    await gotoDirectSite(page, '', c.q);

    let lastDump = null;
    await expect.poll(async () => {
      lastDump = await readDump(page);
      if (lastDump.score == null) return null;
      if (/Checking live sources|Confirming location/i.test(lastDump.headline || '')) return null;
      return lastDump.score;
    }, { timeout: 180_000, intervals: [500, 1000, 2000] }).toBe(c.score);

    console.log(`${c.fixture} settled`, JSON.stringify(lastDump));
    expect(lastDump.headline).toMatch(/Strong|Not yet verified|Not feasible/i);
    replay.assertNoUnhandled();
  });
}