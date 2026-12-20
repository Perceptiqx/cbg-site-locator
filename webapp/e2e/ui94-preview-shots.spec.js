/**
 * UI 9.4 fix 3 — screenshots FROM the deployed Vercel preview (not localhost).
 * Set PREVIEW_URL to the shareable / branch preview URL before running.
 *
 *   PREVIEW_URL='https://…vercel.app/?_vercel_share=…' \
 *   M94_SHOT_DIR=/cursor/stores/…/media/ui-9.4 \
 *   npx playwright test e2e/ui94-preview-shots.spec.js
 */
import { test, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const PREVIEW = process.env.PREVIEW_URL || '';
const SHOT_DIR = process.env.M94_SHOT_DIR
  || '/cursor/stores/bc-791e37ff-a460-429b-ad9f-8a32caa09585/media/ui-9.4';
const ARTIFACTS = '/opt/cursor/artifacts';
const PIN_A = '16.883371,80.249547';

function ensureDirs() {
  for (const d of [SHOT_DIR, ARTIFACTS, path.join(ARTIFACTS, 'ui94-shots')]) {
    fs.mkdirSync(d, { recursive: true });
  }
}

async function shot(page, name) {
  ensureDirs();
  const file = `${name}.png`;
  const dest = path.join(SHOT_DIR, file);
  await page.screenshot({ path: dest, fullPage: false });
  fs.copyFileSync(dest, path.join(ARTIFACTS, file));
  fs.copyFileSync(dest, path.join(ARTIFACTS, 'ui94-shots', file));
  return dest;
}

async function dismissWelcome(page) {
  await page.evaluate(() => {
    document.body.classList.add('exploring');
    const w = document.getElementById('welcome');
    if (w) w.hidden = true;
    document.dispatchEvent(new CustomEvent('explore-started'));
  });
  await page.locator('#welcome').waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
}

async function waitAtlas(page) {
  await page.waitForFunction(() => !!(window.__atlas?.map && window.__cbgAtlas), null, { timeout: 120_000 });
}

async function ensureLightBasemap(page) {
  await page.evaluate(() => {
    const app = window.__atlas;
    const setBm = window.__cbgAtlas?.setBasemap;
    if (!app?.map || typeof setBm !== 'function') return;
    if (app.basemap === 'terrain' || app.basemap === 'blank' || !app.basemap) setBm('light', false);
    const t = document.getElementById('toast');
    if (t) { t.classList.remove('show'); t.textContent = ''; }
  });
  await page.waitForTimeout(2000);
  await page.evaluate(() => {
    const t = document.getElementById('toast');
    if (t) { t.classList.remove('show'); t.textContent = ''; }
  });
}

async function openPin(page) {
  const base = PREVIEW.replace(/\?.*$/, '');
  const sep = PREVIEW.includes('?') ? '&' : '?';
  // Preserve share token when present.
  let url = PREVIEW;
  if (/[?&]site=/.test(url)) url = url.replace(/([?&])site=[^&]*/, `$1site=${PIN_A}`);
  else url = `${PREVIEW}${sep}site=${PIN_A}`;
  // If PREVIEW already has query from share link, site= append is fine.
  if (!PREVIEW.includes('site=')) {
    url = PREVIEW.includes('?')
      ? `${PREVIEW}&site=${PIN_A}`
      : `${base}?site=${PIN_A}`;
  }
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await waitAtlas(page);
  await dismissWelcome(page);
  await page.locator('#panel.open .m88-shell').waitFor({ state: 'visible', timeout: 120_000 });
}

async function waitDecisionReady(page) {
  await page.waitForFunction(() => {
    const nodes = [...document.querySelectorAll('.m88-top-score, .m88-peek-score, [data-feature="decision-gauges"] .m88-num')];
    return nodes.some(n => /\d/.test(n.textContent || ''));
  }, { timeout: 180_000 }).catch(() => {});
  await page.waitForTimeout(2000);
}

async function setTab(page, tab) {
  await page.evaluate((t) => {
    const btn = document.querySelector(`[data-m88-tab="${t}"]`);
    if (btn) btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    document.dispatchEvent(new CustomEvent('analysis-navigate', { detail: { section: t, tab: t } }));
  }, tab);
  await page.waitForFunction((t) => {
    const panel = document.querySelector(`[data-analysis-view="${t}"]`);
    return !!(panel && !panel.hidden);
  }, tab, { timeout: 20_000 });
  await page.waitForTimeout(600);
}

test.describe('UI 9.4 preview shots (deployed)', () => {
  test.skip(!PREVIEW, 'Set PREVIEW_URL to the deployed Vercel preview');

  test('boards 8–10 from preview URL', async ({ page }) => {
    test.setTimeout(600_000);
    ensureDirs();

    // —— Explore 1440×900 after Just explore ——
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(PREVIEW, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await waitAtlas(page);
    await page.waitForTimeout(1000);
    // Prefer clicking the real button when welcome is visible.
    const exploreBtn = page.locator('#btn-explore-map');
    if (await exploreBtn.isVisible().catch(() => false)) {
      await exploreBtn.click();
    } else {
      await dismissWelcome(page);
    }
    await ensureLightBasemap(page);
    await expect(page.locator('#explore-rail:not([hidden])')).toBeVisible({ timeout: 20_000 });
    const bm = await page.evaluate(() => window.__atlas?.basemap);
    expect(['light', 'streets', 'light-raster'].includes(bm), `light basemap not terrain (${bm})`).toBe(true);
    await shot(page, 'explore-desktop');

    // —— Site Decision 1440×900 ——
    await openPin(page);
    await waitDecisionReady(page);
    await ensureLightBasemap(page);
    await setTab(page, 'decision');
    await page.evaluate(() => window.__cbgAtlas?.autoFrameSite?.());
    await page.waitForTimeout(1200);
    await shot(page, 'site-decision-desktop');

    // —— Site Delivery 1440×900 ——
    await setTab(page, 'site');
    await page.evaluate(() => window.__cbgAtlas?.autoFrameSite?.());
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      const list = document.querySelector('[data-analysis-view="site"]:not([hidden]) .m88-cascade-stations');
      list?.scrollIntoView({ block: 'start' });
    });
    await page.waitForTimeout(500);
    // Wait for cascade markers to paint after Delivery tab / assessment settle.
    await page.waitForFunction(() => {
      const n = window.__cbgAtlas?.countRouteStationsRendered?.() ?? 0;
      const listed = window.__cbgAtlas?.getLastRouteStations?.()?.length ?? 0;
      return n > 0 || listed > 0;
    }, { timeout: 60_000 }).catch(() => {});
    // Force a re-paint from last scored analysis if still empty.
    await page.evaluate(() => {
      if ((window.__cbgAtlas?.countRouteStationsRendered?.() || 0) > 0) return;
      document.dispatchEvent(new CustomEvent('map-tab-preset', { detail: { tab: 'site' } }));
      window.__cbgAtlas?.autoFrameSite?.();
    });
    await page.waitForTimeout(800);
    const routeCheck = await page.evaluate(() => {
      const n = window.__cbgAtlas?.countRouteStationsRendered?.() ?? -1;
      const listed = window.__cbgAtlas?.getLastRouteStations?.()?.length ?? 0;
      const A = window.__atlas?._lastScored || {};
      const chosen = (A.routes || []).find(r => r.chosen) || (A.routes || [])[0];
      return { n, listed, expected: chosen?.cascadeStations ?? null, mode: chosen?.mode };
    });
    if (routeCheck.expected > 0) {
      // Prefer source list length (exact routes[] paint); rendered count can include
      // a tap-off/SS feature that still carries a numeric label during style settle.
      const got = routeCheck.listed > 0 ? routeCheck.listed : routeCheck.n;
      expect(got, `preview route stations ${JSON.stringify(routeCheck)}`).toBe(Math.round(+routeCheck.expected));
      expect(routeCheck.n, `map renders cascade markers ${JSON.stringify(routeCheck)}`).toBeGreaterThan(0);
    }
    await shot(page, 'site-route-desktop');

    // —— Tablet Decision 1024×768 ——
    await page.setViewportSize({ width: 1024, height: 768 });
    await openPin(page);
    await waitDecisionReady(page);
    await setTab(page, 'decision');
    await page.evaluate(() => {
      window.__atlas?.map?.resize?.();
      window.__cbgAtlas?.autoFrameSite?.();
    });
    await page.waitForTimeout(1200);
    const tablet = await page.evaluate(() => {
      const c = window.__atlas?.map?.getCenter?.();
      return c ? { lng: +c.lng, lat: +c.lat, z: +window.__atlas.map.getZoom() } : null;
    });
    expect(tablet?.lng).toBeGreaterThan(79.8);
    expect(tablet?.lng).toBeLessThan(80.7);
    expect(tablet?.lat).toBeGreaterThan(16.5);
    expect(tablet?.lat).toBeLessThan(17.3);
    await shot(page, 'site-decision-tablet');

    // —— Phone peek / half / tapped 390×844 ——
    await page.setViewportSize({ width: 390, height: 844 });
    await openPin(page);
    await waitDecisionReady(page);
    await page.evaluate(() => {
      const SNAPS = { peek: 28, half: 60, full: 100 };
      const panel = document.getElementById('panel');
      document.body.classList.add('m88-sheet-mode');
      panel.classList.add('open');
      panel.dataset.sheetSnap = 'peek';
      panel.style.setProperty('--sheet-snap', String(SNAPS.peek));
      window.__cbgAtlas?.autoFrameSite?.();
    });
    await page.waitForTimeout(800);
    await shot(page, 'site-phone-peek');

    await page.evaluate(() => {
      const panel = document.getElementById('panel');
      document.body.classList.add('m88-sheet-mode', 'm88-sheet-above-peek');
      panel.dataset.sheetSnap = 'half';
      panel.style.setProperty('--sheet-snap', '60');
    });
    await setTab(page, 'decision');
    await page.waitForTimeout(500);
    await shot(page, 'site-phone-half');

    await page.evaluate(() => {
      const panel = document.getElementById('panel');
      panel.dataset.sheetSnap = 'peek';
      panel.style.setProperty('--sheet-snap', '28');
      document.body.classList.remove('m88-sheet-above-peek');
    });
    await setTab(page, 'site');
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const stations = window.__cbgAtlas?.getLastRouteStations?.() || [];
      const s = stations.find(x => x.coordinates) || {
        coordinates: [80.29, 16.90],
        label: '1',
        fullName: 'Cascade station 1',
      };
      const feat = {
        type: 'Feature',
        properties: {
          label: String(s.label || '1'),
          fullName: s.fullName || s.name || 'Cascade station',
          kind: 'Cascade station',
          kgDay: s.kgDay,
        },
        geometry: { type: 'Point', coordinates: s.coordinates },
      };
      window.__cbgAtlas?.inspectSiteStation?.(feat);
    });
    await expect(page.locator('#inspect-card.open')).toBeVisible({ timeout: 10_000 });
    await shot(page, 'site-phone-tapped-station');
  });
});
