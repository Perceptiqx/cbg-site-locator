#!/usr/bin/env node
/** One pin: fixture replay in browser → dump _lastScored vs ui. */
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installGoldenFixtureRoutes } from '../e2e/helpers/golden-fixture-routes.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const PORT = Number(process.env.PW_PORT || 4173);
const BASE = process.env.PREVIEW_URL || `http://127.0.0.1:${PORT}`;

const pin = process.argv[2] || 'Kondapalli';
const q = process.argv[3] || '16.668135,80.544983';

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await installGoldenFixtureRoutes(page, pin);
  const url = new URL(BASE);
  url.searchParams.set('site', q);
  await page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.waitForFunction(
    () => !!(window.__atlas?.map && window.__cbgAtlas?.basemapTilesLoaded),
    null,
    { timeout: 120_000 },
  );
  await page.locator('#panel.open .m88-shell, #panel.open .m88-peek').first()
    .waitFor({ state: 'attached', timeout: 120_000 });

  await page.waitForFunction(() => {
    const h = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim() || '';
    if (/Checking|Confirming|Provisional/i.test(h)) return false;
    const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim() || '';
    return h.length > 0 && (/^\d+$/.test(gauge) || /Not feasible/i.test(h));
  }, null, { timeout: 180_000 });

  const dump = await page.evaluate(() => {
    const A = window.__atlas?._lastScored;
    const analysis = window.__atlas?._lastAnalysis;
    const econ = A?.basisEconomics || A?.economics;
    return {
      score: A?.score?.score,
      verdict: A?.decision?.feasibility?.outcome,
      marginKg: econ?.marginKg,
      routeMode: A?.basisRoute?.mode,
      parts100: A?.score?.parts?.map((p) => ({ id: p.id, v: p.score100 })),
      ga: analysis?.ga?.code,
      tapoffD: analysis?.tapoff?.d,
      liveKeys: Object.keys(window.__atlas?._lastLive || {}),
      routesN: window.__atlas?._lastLive?.routes?.routes?.length,
      osmRoads: window.__atlas?._lastLive?.osm?.roads?.length,
      landClass: window.__atlas?._lastLive?.landcoverAtPin?.class,
      headline: document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim(),
      gauge: document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim(),
    };
  });
  console.log(JSON.stringify({ pin, base: BASE, dump }, null, 2));
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});