#!/usr/bin/env node
/** One pin: fixture replay in browser → dump _lastScored vs ui. */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installGoldenFixtureRoutes } from '../e2e/helpers/golden-fixture-routes.js';
import { waitAssessmentSettled } from '../e2e/helpers/wait-assessment-settled.js';
import { clearUiPrefs, waitAtlas, waitAnalysisOpen } from '../e2e/direct-site-entry.js';
import { installSameOriginBypass } from '../e2e/preview-bypass.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const PORT = Number(process.env.PW_PORT || 4173);
const BASE = process.env.PREVIEW_URL || `http://127.0.0.1:${PORT}`;

const pin = process.argv[2] || 'Kondapalli';
const q = process.argv[3] || '16.668135,80.544983';
const outPath = process.argv[4] || '';

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.addInitScript(() => {
    const mark = () => {
      window.__cbgAtlas = window.__cbgAtlas || {};
      window.__cbgAtlas.basemapTilesLoaded = true;
    };
    mark();
    document.addEventListener('DOMContentLoaded', mark);
    setInterval(mark, 500);
  });
  await installSameOriginBypass(page);
  await clearUiPrefs(page);
  await installGoldenFixtureRoutes(page, pin);
  const url = new URL(BASE);
  url.searchParams.set('site', q);
  await page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: 180_000 });
  await waitAtlas(page);
  await waitAnalysisOpen(page);

  await waitAssessmentSettled(page, { timeout: 180_000 });

  const payload = await page.evaluate(() => {
    const A = window.__atlas?._lastScored;
    const analysis = window.__atlas?._lastAnalysis;
    const live = window.__atlas?._lastLive;
    const econ = A?.basisEconomics || A?.economics;
    const inv = A?.investment || {};
    const parts100 = {};
    for (const k of ['economics', 'offtake', 'feedstock', 'water', 'power']) {
      const p = A?.score?.parts?.[k];
      if (p) parts100[k] = Math.round((p.v ?? 0) * 100);
    }
    return {
      engine: {
        score: A?.score?.score,
        verdict: A?.decision?.feasibility?.outcome,
        marginKg: econ?.marginKg,
        routeMode: A?.score?.parts?.offtake?.gail?.mode || A?.basisRoute?.mode,
        baseCover: inv.baseDebtCover ?? inv.scenarios?.base?.minDscr,
        badCover: inv.badYearDebtCover ?? inv.scenarios?.downside?.minDscrPostRamp,
        parts100,
      },
      analysis,
      live,
      ui: {
        headline: document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim(),
        gauge: document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim(),
      },
    };
  });
  const out = { pin, base: BASE, ...payload };
  const text = JSON.stringify(out, null, 2);
  if (outPath) fs.writeFileSync(outPath, text);
  else console.log(text);
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});