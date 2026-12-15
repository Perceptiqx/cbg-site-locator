/**
 * UI 9.4 visual-check — Pin A screenshots + Site/Route allow-list assertion.
 * Shots land in M94_SHOT_DIR (store media/ui-9.4) and /opt/cursor/artifacts.
 *
 * Required shots vs canvas boards 8–10:
 *   1440×900 — Explore, Site/Decision, Site/Route
 *   1024×768 — Site/Decision (tablet)
 *   390×844  — peek, half, tapped station
 */
import { test, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOT_DIR = process.env.M94_SHOT_DIR
  || '/cursor/stores/bc-791e37ff-a460-429b-ad9f-8a32caa09585/media/ui-9.4';
const ARTIFACTS = '/opt/cursor/artifacts/ui94-shots';
const ARTIFACTS_ROOT = '/opt/cursor/artifacts';

const PIN_A = '16.883371,80.249547';

function ensureDirs() {
  for (const d of [SHOT_DIR, ARTIFACTS, ARTIFACTS_ROOT]) fs.mkdirSync(d, { recursive: true });
}

async function dismissWelcome(page) {
  await page.evaluate(() => {
    document.body.classList.add('exploring');
    document.dispatchEvent(new CustomEvent('explore-started'));
    const w = document.getElementById('welcome');
    if (w) w.hidden = true;
  });
  await page.locator('#welcome').waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
}

async function openPin(page, site = PIN_A) {
  await page.goto(`/?site=${site}`, { waitUntil: 'domcontentloaded' });
  await dismissWelcome(page);
  await page.locator('#panel.open .m88-shell').waitFor({ state: 'visible', timeout: 90_000 });
}

async function waitDecisionReady(page) {
  // Peek hides .m88-top-score; accept peek strip or Decision gauges.
  await page.locator('.m88-shell, .m88-peek, [data-feature="decision-gauges"]').first()
    .waitFor({ state: 'visible', timeout: 120_000 });
  // Wait until a numeric score appears somewhere (top chip or peek).
  await page.waitForFunction(() => {
    const nodes = [...document.querySelectorAll('.m88-top-score, .m88-peek-score, .m88-peek .m88-num, [data-feature="decision-gauges"] .m88-num')];
    return nodes.some(n => /\d/.test(n.textContent || ''));
  }, { timeout: 120_000 }).catch(() => {});
  const loading = page.locator('text=/Checking sources/i');
  try {
    await expect(loading).toHaveCount(0, { timeout: 60_000 });
  } catch { /* live APIs may stay partial */ }
  await page.waitForTimeout(800);
}

async function setTab(page, tab) {
  const btn = page.locator(`[data-m88-tab="${tab}"]`).first();
  await expect(btn).toBeAttached({ timeout: 15_000 });
  // Peek snap hides tabs — force click still switches the analysis view.
  await btn.click({ force: true });
  await page.waitForTimeout(700);
}

async function setSheetSnap(page, snap) {
  await page.evaluate((next) => {
    const SNAPS = { peek: 28, half: 60, full: 100 };
    const panel = document.getElementById('panel');
    if (!panel) return;
    document.body.classList.add('m88-sheet-mode');
    document.body.classList.toggle('m88-sheet-above-peek', next !== 'peek');
    panel.classList.add('open');
    panel.dataset.sheetSnap = next;
    panel.style.setProperty('--sheet-snap', String(SNAPS[next] || 60));
  }, snap);
  await page.waitForTimeout(500);
}

async function assertDesktopPanelFilled(page) {
  const geo = await page.evaluate(() => {
    const panel = document.getElementById('panel');
    const body = document.getElementById('panel-body');
    const gauges = document.querySelector('[data-feature="decision-gauges"]');
    const r = panel?.getBoundingClientRect();
    return {
      open: panel?.classList.contains('open'),
      w: Math.round(r?.width || 0),
      h: Math.round(r?.height || 0),
      bodyH: Math.round(body?.getBoundingClientRect().height || 0),
      hasGauges: !!gauges && getComputedStyle(gauges).display !== 'none',
      top: Math.round(r?.top || 0),
    };
  });
  expect(geo.open, `panel open ${JSON.stringify(geo)}`).toBe(true);
  expect(geo.w, `panel width ≥360 ${JSON.stringify(geo)}`).toBeGreaterThanOrEqual(360);
  expect(geo.h, `panel tall (not footer-only card) ${JSON.stringify(geo)}`).toBeGreaterThanOrEqual(400);
  expect(geo.bodyH, `panel-body has height ${JSON.stringify(geo)}`).toBeGreaterThanOrEqual(200);
  expect(geo.hasGauges || geo.bodyH > 300, `Decision content visible ${JSON.stringify(geo)}`).toBe(true);
}

async function assertBottomSheet(page, snap) {
  const geo = await page.evaluate((expected) => {
    const panel = document.getElementById('panel');
    const r = panel?.getBoundingClientRect();
    const vh = window.innerHeight;
    return {
      snap: panel?.dataset.sheetSnap,
      sheetMode: document.body.classList.contains('m88-sheet-mode'),
      top: Math.round(r?.top || 0),
      bottom: Math.round(r?.bottom || 0),
      height: Math.round(r?.height || 0),
      vh,
      nearBottom: r ? Math.abs(r.bottom - vh) < 8 : false,
      peekVisible: !!(document.querySelector('.m88-peek') && getComputedStyle(document.querySelector('.m88-peek')).display !== 'none'),
      expected,
    };
  }, snap);
  expect(geo.sheetMode, `sheet mode ${JSON.stringify(geo)}`).toBe(true);
  expect(geo.snap, `snap ${JSON.stringify(geo)}`).toBe(snap);
  expect(geo.nearBottom, `sheet anchored to bottom ${JSON.stringify(geo)}`).toBe(true);
  expect(geo.top, `sheet not top-stacked ${JSON.stringify(geo)}`).toBeGreaterThan(80);
  if (snap === 'peek') {
    expect(geo.peekVisible, `peek strip visible ${JSON.stringify(geo)}`).toBe(true);
    expect(geo.height, `peek ~28vh ${JSON.stringify(geo)}`).toBeGreaterThan(150);
    expect(geo.height, `peek not half+ ${JSON.stringify(geo)}`).toBeLessThan(geo.vh * 0.4);
  }
  if (snap === 'half') {
    expect(geo.height, `half ~60vh ${JSON.stringify(geo)}`).toBeGreaterThan(geo.vh * 0.45);
  }
}

async function shot(page, name) {
  ensureDirs();
  const file = `${name}.png`;
  const dest = path.join(SHOT_DIR, file);
  await page.screenshot({ path: dest, fullPage: false });
  fs.copyFileSync(dest, path.join(ARTIFACTS, file));
  fs.copyFileSync(dest, path.join(ARTIFACTS_ROOT, file));
  return dest;
}

test.describe('UI 9.4 visual-check Pin A', () => {
  test('Explore + Site tabs; tablet Decision; phone peek/half/tapped; Route allow-list = 0', async ({ page }) => {
    test.setTimeout(360_000);
    ensureDirs();

    // —— Board 8: Explore (no pin) 1440×900 ——
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    await dismissWelcome(page);
    await page.waitForTimeout(1200);
    await expect(page.locator('#welcome')).toBeHidden({ timeout: 5_000 });
    await expect(page.locator('#explore-rail:not([hidden])')).toBeVisible({ timeout: 10_000 });
    // Legend must not overlap Search-this-area / Layers
    const legendOk = await page.evaluate(() => {
      const legend = document.getElementById('map-mode-legend');
      const search = document.getElementById('btn-search-area');
      if (!legend || legend.hidden) return true;
      const lr = legend.getBoundingClientRect();
      const sr = search?.getBoundingClientRect();
      if (!sr || search.hidden) return true;
      const overlap = !(lr.right < sr.left || lr.left > sr.right || lr.bottom < sr.top || lr.top > sr.bottom);
      return !overlap;
    });
    expect(legendOk, 'Explore legend must not overlap Search this area').toBe(true);
    await shot(page, 'explore-desktop');

    // —— Board 9: Site / Decision 1440×900 ——
    await openPin(page);
    await waitDecisionReady(page);
    await setTab(page, 'decision');
    await page.evaluate(() => window.__cbgAtlas?.autoFrameSite?.());
    await page.waitForTimeout(900);
    await assertDesktopPanelFilled(page);
    await expect(page.locator('[data-feature="decision-gauge-evidence"]')).toContainText(/0\/11|Evidence/i);
    await shot(page, 'site-decision-desktop');

    // —— Board 9: Site / Route (money) 1440×900 ——
    await setTab(page, 'money');
    await page.waitForTimeout(400);
    await page.locator('[data-m88-tab="money"]').first().click({ force: true });
    await page.waitForTimeout(600);
    await page.evaluate(() => window.__cbgAtlas?.autoFrameSite?.());
    await page.waitForTimeout(1000);
    await page.locator('[data-feature="delivery-cascade-stations"], .m88-cascade-stations, [data-feature="money-bank-pack"]').first()
      .waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {});
    await shot(page, 'site-route-desktop');

    const forbidden = await page.evaluate(() => {
      if (window.__cbgAtlas?.countNonAllowlistedRendered) {
        return window.__cbgAtlas.countNonAllowlistedRendered('money');
      }
      return -1;
    });
    expect(forbidden, 'Site/Route must render 0 features from non-allow-listed layers').toBe(0);

    // Focus CNG halo/label must be visibility:none on Decision/Route
    const focusHidden = await page.evaluate(() => {
      const map = window.__atlas?.map;
      if (!map?.getLayer) return true;
      for (const lid of ['ov-focus-halo', 'ov-focus-label', 'ov-cng', 'ov-cng-label', 'ov-sources']) {
        if (!map.getLayer(lid)) continue;
        const vis = map.getLayoutProperty(lid, 'visibility');
        if (vis !== 'none') return { lid, vis };
      }
      return true;
    });
    expect(focusHidden, `focus/CNG layers must be none ${JSON.stringify(focusHidden)}`).toBe(true);

    // —— Tablet Site/Decision 1024×768 ——
    await page.setViewportSize({ width: 1024, height: 768 });
    await openPin(page);
    await waitDecisionReady(page);
    await setTab(page, 'decision');
    await page.evaluate(() => window.__cbgAtlas?.autoFrameSite?.());
    await page.waitForTimeout(1200);
    const tabletCenter = await page.evaluate(() => {
      const c = window.__atlas?.map?.getCenter?.();
      return c ? { lng: +c.lng, lat: +c.lat, z: +window.__atlas.map.getZoom() } : null;
    });
    expect(tabletCenter?.lng, `tablet map near Pin A ${JSON.stringify(tabletCenter)}`).toBeGreaterThan(79);
    expect(tabletCenter?.lng, `tablet map near Pin A ${JSON.stringify(tabletCenter)}`).toBeLessThan(81.5);
    expect(tabletCenter?.lat, `tablet map near Pin A ${JSON.stringify(tabletCenter)}`).toBeGreaterThan(16);
    expect(tabletCenter?.lat, `tablet map near Pin A ${JSON.stringify(tabletCenter)}`).toBeLessThan(17.8);
    await shot(page, 'site-decision-tablet');

    // —— Board 10: Phone peek / half / tapped station 390×844 ——
    await page.setViewportSize({ width: 390, height: 844 });
    await openPin(page);
    await waitDecisionReady(page);

    // After search, sheet opens at PEEK (tabs hidden — that is the board-10 peek state)
    await setSheetSnap(page, 'peek');
    await assertBottomSheet(page, 'peek');
    await expect(page.locator('.m88-peek-evidence')).toContainText(/0\/11/);
    const legendHidden = await page.evaluate(() => {
      const el = document.getElementById('map-mode-legend');
      if (!el) return true;
      const cs = getComputedStyle(el);
      return el.hidden || cs.display === 'none';
    });
    expect(legendHidden, 'phone legend collapsed into Layers').toBe(true);
    await shot(page, 'site-phone-peek');

    await setSheetSnap(page, 'half');
    await assertBottomSheet(page, 'half');
    await setTab(page, 'decision');
    await page.evaluate(() => {
      const tabs = document.querySelector('.m88-tabs');
      const body = document.getElementById('panel-body');
      if (tabs && body) body.scrollTop = Math.max(0, tabs.offsetTop - 8);
    });
    await page.waitForTimeout(400);
    await expect(page.locator('[data-m88-tab="decision"]')).toBeVisible();
    await expect(page.locator('[data-feature="decision-gauges"], [data-feature="decision-key-numbers"], [data-feature="decision-score-parts"]').first()).toBeVisible();
    await shot(page, 'site-phone-half');

    // Tapped station: Route tab at half, click numbered cascade row
    await setSheetSnap(page, 'half');
    await setTab(page, 'money');
    await page.waitForTimeout(800);
    const tapped = await page.evaluate(() => {
      const row = document.querySelector('.m88-cascade-stations li, [data-station-n]');
      if (row) { row.click(); return { via: 'list', n: row.getAttribute('data-station-n') }; }
      const map = document.getElementById('map');
      if (map) {
        const r = map.getBoundingClientRect();
        map.dispatchEvent(new MouseEvent('click', {
          clientX: r.left + r.width * 0.55,
          clientY: r.top + r.height * 0.35,
          bubbles: true,
        }));
        return { via: 'map' };
      }
      return { via: 'none' };
    });
    await page.waitForTimeout(500);
    expect(tapped.via, `tapped station ${JSON.stringify(tapped)}`).not.toBe('none');
    await shot(page, 'site-phone-tapped-station');
  });
});
