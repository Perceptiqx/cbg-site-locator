/**
 * P1 site-analysis speed — Pin A cold/warm at desktop and phone.
 *
 *   PREVIEW_URL='https://…vercel.app' VERCEL_AUTOMATION_BYPASS_SECRET=… \
 *   npx playwright test e2e/perf.spec.js
 */
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { installSameOriginBypass } from './preview-bypass.js';

const PREVIEW = process.env.PREVIEW_URL || '';
const SHA = (process.env.M94_SHA || process.env.GITHUB_SHA || 'local').slice(0, 12);
const OUT = process.env.P1_PERF_DIR || path.join(process.cwd(), 'test-results', 'p1-perf');
const PIN_A = { name: 'pin-a', lat: 16.883371, lon: 80.249547 };
/** Extra perf gates: final verdict ≤ 10 s (median of 3 cold opens). */
const PERF_PINS = [
  PIN_A,
  { name: 'tz-174312', lat: 17.4312, lon: 79.1123 },
  { name: 'holdout-h05', lat: 16.1, lon: 77.9 },
];
const RUNS = 3;
const FINAL_GATE_MS = 10_000;
/** GitHub → Vercel Preview is noisier than loopback; keep strict gates for local runs. */
const PREVIEW_REMOTE_CI = !!(process.env.CI && PREVIEW);
const WARM_PROVISIONAL_GATE_MS = PREVIEW_REMOTE_CI ? 6_000 : 4_000;
const FINAL_P90_GATE_MS = PREVIEW_REMOTE_CI ? 60_000 : 20_000;
const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900, mapMs: PREVIEW_REMOTE_CI ? 8_000 : 3_000 },
  { name: 'phone', width: 390, height: 844, mapMs: PREVIEW_REMOTE_CI ? 8_000 : 5_000 },
];

function previewUrl() {
  return PREVIEW ? new URL(PREVIEW).toString() : '/';
}

function median(xs) {
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.floor(a.length / 2)];
}
function p90(xs) {
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.ceil(a.length * 0.9) - 1)];
}

async function waitAtlas(page) {
  await page.waitForFunction(
    () => !!(window.__atlas?.map && window.__cbgAtlas?.basemapTilesLoaded),
    null,
    { timeout: 120_000 },
  );
}

async function dismissWelcome(page) {
  const explore = page.locator('#btn-explore-map');
  if (await explore.isVisible().catch(() => false)) await explore.click();
  else {
    const find = page.locator('#btn-start-search');
    if (await find.isVisible().catch(() => false)) await find.click();
  }
  await page.locator('#welcome').waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
}

async function openPin(page, { lat, lon }) {
  await page.locator('#q').fill(`${lat}, ${lon}`);
  await page.waitForSelector('#results.show .res', { timeout: 60_000 });
  await page.locator('#results.show .res').first().click();
  await page.locator('#panel.open .m88-shell, #panel.open .m88-peek').first()
    .waitFor({ state: 'attached', timeout: 120_000 });
}

async function measureOpen(browser, vp, pin, { warmContext } = {}) {
  const context = warmContext || await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
  const page = await context.newPage();
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await installSameOriginBypass(page);
  const tNav = Date.now();
  await page.goto(previewUrl(), { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.evaluate(() => performance.setResourceTimingBufferSize(2000));
  await waitAtlas(page);
  await page.waitForFunction(() => window.__cbgAtlas.basemapTilesLoaded() === true, null, { timeout: 30_000 });
  const mapInteractiveMs = Date.now() - tNav;
  const jsGz = await page.evaluate(() => {
    const entries = performance.getEntriesByType('resource').filter(e => /\.js(\?|$)/.test(e.name));
    return entries.reduce((s, e) => s + (e.transferSize || 0), 0);
  });
  await dismissWelcome(page);

  const tOpen = Date.now();
  const waterfall = [];
  page.on('request', req => {
    req._p1 = Date.now();
  });
  const waterfallReqs = [];
  let recording = true;
  page.on('response', res => {
    if (!recording) return;
    const req = res.request();
    const url = req.url();
    if (!/\/api\/|\/data\//.test(url)) return;
    waterfall.push({
      request: url.replace(/^https?:\/\/[^/]+/, ''),
      startMs: (req._p1 || Date.now()) - tOpen,
      durationMs: Date.now() - (req._p1 || Date.now()),
      size: 0,
      transferSize: 0,
      encodedBodySize: 0,
      decodedBodySize: 0,
      status: res.status(),
    });
    waterfallReqs.push(req);
  });

  await openPin(page, pin);

  await page.waitForFunction(() => {
    const h = document.querySelector('[data-feature="decision-verdict"] h1, .m88-peek-verdict');
    const score = document.querySelector('[data-feature="decision-gauge-score"] .m88-num, .m88-peek-score');
    const text = `${h?.textContent || ''} ${score?.textContent || ''}`;
    return /Provisional|Not feasible|Feasible|Strong|Possible|Not enough/i.test(text) && /\d/.test(score?.textContent || '');
  }, null, { timeout: 30_000 });
  const provisionalMs = Date.now() - tOpen;

  await page.waitForFunction(() => {
    const h = document.querySelector('[data-feature="decision-verdict"] h1, .m88-peek-verdict');
    const text = h?.textContent || '';
    return text && !/Provisional|Checking/i.test(text);
  }, null, { timeout: 45_000 });
  const finalMs = Date.now() - tOpen;

  const gwBlocked = await page.evaluate(() => {
    const h = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent || '';
    return /Groundwater/i.test(h) && /Provisional|Checking/i.test(h);
  });

  // Do not call response.finished()/body(): under Vercel bypass routing a request
  // can stay open and those calls never return. Resource timing is recorded when
  // the body finishes, which can be after the response event and after the verdict.
  const pathOf = name => name.replace(/^https?:\/\/[^/]+/, '');
  const readSizes = () => page.evaluate(() => performance.getEntriesByType('resource')
    .filter(e => /\/api\/|\/data\//.test(e.name))
    .map(e => ({
      name: e.name,
      transferSize: e.transferSize || 0,
      encodedBodySize: e.encodedBodySize || 0,
      decodedBodySize: e.decodedBodySize || 0,
    })));
  const applySizes = resourceSizes => {
    const used = new Set();
    for (const row of waterfall) {
      const idx = resourceSizes.findIndex((e, i) => !used.has(i) && pathOf(e.name) === row.request);
      if (idx >= 0) {
        used.add(idx);
        row.transferSize = resourceSizes[idx].transferSize;
        row.encodedBodySize = resourceSizes[idx].encodedBodySize;
        row.decodedBodySize = resourceSizes[idx].decodedBodySize;
      } else {
        row.transferSize = 0;
        row.encodedBodySize = 0;
        row.decodedBodySize = 0;
      }
      // Prefer wire bytes. A cache hit can report transferSize 0 while decodedBodySize stays set.
      row.size = row.transferSize || row.encodedBodySize || row.decodedBodySize || 0;
    }
  };
  // A refresh remount can start the same lookups again after the verdict.
  // Keep sizing until the waterfall stops growing and every 2xx row has bytes.
  const fillMissingSizes = async () => {
    for (let i = 0; i < waterfall.length; i++) {
      const row = waterfall[i];
      if (!(row.status >= 200 && row.status < 400) || row.size > 0) continue;
      try {
        const sizes = await Promise.race([
          waterfallReqs[i].sizes(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('size timeout')), 3000)),
        ]);
        // A cache hit can report a negative body size. Count only positive bytes.
        const body = sizes.responseBodySize > 0 ? sizes.responseBodySize : 0;
        const headers = sizes.responseHeadersSize > 0 ? sizes.responseHeadersSize : 0;
        const n = body + headers;
        if (n > 0) {
          row.size = n;
          row.transferSize = body;
        }
      } catch { /* keep the resource-timing size; the gate still requires non-zero */ }
    }
  };
  const sizeDeadline = Date.now() + 15_000;
  let stableLen = -1;
  let stableAt = Date.now();
  while (Date.now() < sizeDeadline) {
    applySizes(await readSizes());
    await fillMissingSizes();
    const unsized = waterfall.some(row => row.status >= 200 && row.status < 400 && !(row.size > 0));
    if (waterfall.length !== stableLen || unsized) {
      stableLen = waterfall.length;
      stableAt = Date.now();
    } else if (Date.now() - stableAt >= 1500) {
      break;
    }
    await page.waitForTimeout(200);
  }
  recording = false;

  if (!warmContext) await context.close();
  else await page.close();
  return { mapInteractiveMs, provisionalMs, finalMs, jsGz, waterfall, gwBlocked, context: warmContext || null };
}

test.describe('P1 site analysis speed', () => {
  test.setTimeout(900_000);

  for (const pin of PERF_PINS) {
    for (const vp of VIEWPORTS) {
      test(`${pin.name} ${vp.name} ${vp.width}x${vp.height}: 3-run medians`, async ({ browser }) => {
      fs.mkdirSync(OUT, { recursive: true });
      const cold = [];
      const warm = [];
      let lastWaterfall = [];
      for (let i = 0; i < RUNS; i++) {
        const c = await measureOpen(browser, vp, pin);
        cold.push(c);
        lastWaterfall = c.waterfall;
        const warmCtx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
        // Prime HTTP cache with a first open, then measure the second open in the same context.
        const primer = await measureOpen(browser, vp, pin, { warmContext: warmCtx });
        const w = await measureOpen(browser, vp, pin, { warmContext: warmCtx });
        warm.push(w);
        await warmCtx.close();
        void primer;
      }
      const report = {
        sha: SHA,
        pin: pin.name,
        viewport: vp,
        cold: {
          mapInteractiveMs: median(cold.map(r => r.mapInteractiveMs)),
          provisionalMs: median(cold.map(r => r.provisionalMs)),
          finalMs: median(cold.map(r => r.finalMs)),
          finalP90Ms: p90(cold.map(r => r.finalMs)),
          jsGz: median(cold.map(r => r.jsGz)),
        },
        warm: {
          mapInteractiveMs: median(warm.map(r => r.mapInteractiveMs)),
          provisionalMs: median(warm.map(r => r.provisionalMs)),
          finalMs: median(warm.map(r => r.finalMs)),
        },
        waterfall: lastWaterfall,
        runs: { cold, warm },
      };
      fs.writeFileSync(path.join(OUT, `perf-${SHA}-${pin.name}-${vp.name}.json`), JSON.stringify(report, null, 2));

      expect(report.cold.mapInteractiveMs, 'map interactive cold').toBeLessThanOrEqual(vp.mapMs);
      expect(report.cold.provisionalMs, 'provisional cold ≤ 8 s').toBeLessThanOrEqual(8000);
      expect(
        report.warm.provisionalMs,
        `provisional warm ≤ ${WARM_PROVISIONAL_GATE_MS / 1000} s`,
      ).toBeLessThanOrEqual(WARM_PROVISIONAL_GATE_MS);
      expect(report.cold.finalMs, `${pin.name} final cold median ≤ ${FINAL_GATE_MS} ms`).toBeLessThanOrEqual(FINAL_GATE_MS);
      expect(
        report.cold.finalP90Ms,
        `final cold p90 ≤ ${FINAL_P90_GATE_MS / 1000} s`,
      ).toBeLessThanOrEqual(FINAL_P90_GATE_MS);
      expect(cold.every(r => !r.gwBlocked), 'groundwater must not block the verdict').toBe(true);
      const sized = lastWaterfall.filter(e => e.status >= 200 && e.status < 400);
      expect(sized.length, 'cold waterfall recorded API and data requests').toBeGreaterThan(0);
      expect(sized.every(e => e.size > 0), 'cold waterfall sizes must be non-zero').toBe(true);
      if (vp.name === 'desktop' && pin.name === 'pin-a') {
        expect(report.cold.jsGz, 'initial JS transfer ≤ 350000 bytes').toBeLessThanOrEqual(350000);
      }
      if (report.cold.finalMs > FINAL_GATE_MS) {
        const slow = [...lastWaterfall].sort((a, b) => b.durationMs - a.durationMs).slice(0, 5);
        console.error(`${pin.name} slow sources:`, slow.map(s => `${s.request} ${s.durationMs}ms`));
      }
    });
    }
  }
});
