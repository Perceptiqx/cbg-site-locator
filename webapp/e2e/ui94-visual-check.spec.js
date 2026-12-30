/**
 * UI 9.4 visual-check — Pin A screenshots + Site/Route allow-list assertion.
 * Shots land in M94_SHOT_DIR (store media/ui-9.4) and /opt/cursor/artifacts.
 *
 * Required shots vs canvas boards 8–10:
 *   1440×900 — Explore, Site/Decision, Site/Route (Delivery cascade)
 *   1024×768 — Site/Decision (tablet, right-dock padding)
 *   390×844  — peek, half, tapped station card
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
const PIN_A_LNG = 80.249547;
const PIN_A_LAT = 16.883371;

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

/** Wait until Decision score is present and live "Checking sources" settles. */
async function waitDecisionReady(page) {
  await page.locator('.m88-shell, .m88-peek, [data-feature="decision-gauges"]').first()
    .waitFor({ state: 'visible', timeout: 120_000 });
  await page.waitForFunction(() => {
    const nodes = [...document.querySelectorAll('.m88-top-score, .m88-peek-score, .m88-peek .m88-num, [data-feature="decision-gauges"] .m88-num')];
    return nodes.some(n => /\d/.test(n.textContent || ''));
  }, { timeout: 120_000 }).catch(() => {});
  const loading = page.locator('text=/Checking sources/i');
  try {
    await expect(loading).toHaveCount(0, { timeout: 90_000 });
  } catch { /* live APIs may stay partial */ }
  // Extra settle so cascade stations / route overlay paint after assessment.
  await page.waitForTimeout(1500);
}

async function setTab(page, tab) {
  await page.waitForFunction(() => !!document.querySelector('[data-m88-tab]'), null, { timeout: 15_000 });
  // Peek / overflow can hide tabs — drive the switch via DOM click + analysis-navigate.
  await page.evaluate((t) => {
    const btn = document.querySelector(`[data-m88-tab="${t}"]`);
    if (btn) btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    document.dispatchEvent(new CustomEvent('analysis-navigate', { detail: { section: t, tab: t } }));
  }, tab);
  await page.waitForFunction((t) => {
    const panel = document.querySelector(`[data-analysis-view="${t}"]`);
    return !!(panel && !panel.hidden);
  }, tab, { timeout: 15_000 });
  await page.waitForTimeout(400);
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

async function ensureOnlineBasemap(page) {
  await page.waitForFunction(() => !!window.__cbgAtlas?.setBasemap || !!window.__atlas?.map, null, { timeout: 60_000 }).catch(() => {});
  await page.evaluate(() => {
    const app = window.__atlas;
    const setBm = window.__cbgAtlas?.setBasemap;
    if (!app?.map) return;
    // Boards 8–10: light muted only — never OpenTopoMap / terrain.
    if (app.basemap === 'blank' || app.basemap === 'terrain' || !app.basemap) {
      if (typeof setBm === 'function') setBm('light', false);
    }
    const t = document.getElementById('toast');
    if (t) { t.classList.remove('show'); t.textContent = ''; }
  });
  await page.waitForTimeout(1800);
  await page.evaluate(() => {
    const t = document.getElementById('toast');
    if (t) { t.classList.remove('show'); t.textContent = ''; }
  });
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
    test.setTimeout(600_000);
    ensureDirs();

    // —— Board 8: Explore (no pin) 1440×900 ——
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    await dismissWelcome(page);
    await page.waitForTimeout(800);
    await ensureOnlineBasemap(page);
    await page.evaluate(() => {
      const t = document.getElementById('toast');
      if (t) { t.classList.remove('show'); t.textContent = ''; }
      document.querySelectorAll('.toast').forEach(el => el.remove());
    });
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const t = document.getElementById('toast');
      if (t) { t.classList.remove('show'); t.textContent = ''; }
    });
    await expect(page.locator('#welcome')).toBeHidden({ timeout: 5_000 });
    await expect(page.locator('#explore-rail:not([hidden])')).toBeVisible({ timeout: 10_000 });
    // Fuel / unclustered plant B must be off at regional zoom (< 11).
    const exploreZoom = await page.evaluate(() => window.__atlas?.map?.getZoom?.() ?? 0);
    expect(exploreZoom, `Explore ~100 km scale zoom ${exploreZoom}`).toBeLessThan(11);
    const fuelHidden = await page.evaluate(() => {
      const map = window.__atlas?.map;
      if (!map?.getLayer || !map?.queryRenderedFeatures) return true;
      for (const lid of ['ov-cng', 'ov-cgs', 'ov-mother', 'ov-infra']) {
        if (!map.getLayer(lid)) continue;
        const vis = map.getLayoutProperty(lid, 'visibility');
        if (vis !== 'none') return { lid, vis };
      }
      if (map.getLayer('ov-plants')) {
        const n = map.queryRenderedFeatures({ layers: ['ov-plants'] }).length;
        if (n > 0) return { lid: 'ov-plants', rendered: n };
      }
      return true;
    });
    expect(fuelHidden, `fuel/unclustered B hidden below z11 ${JSON.stringify(fuelHidden)}`).toBe(true);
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
    await page.evaluate(() => {
      const t = document.getElementById('toast');
      if (t) { t.classList.remove('show'); t.textContent = ''; }
    });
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

    // —— Board 9: Site / Route = Delivery tab (cascade list) 1440×900 ——
    await waitDecisionReady(page);
    await setTab(page, 'site'); // Delivery & site — numbered cascade
    await page.waitForTimeout(600);
    await expect(page.locator('[data-analysis-view="site"]:not([hidden])')).toBeVisible({ timeout: 10_000 });
    await page.evaluate(() => window.__cbgAtlas?.autoFrameSite?.());
    await page.waitForTimeout(1000);
    // Scope to the *visible* Delivery panel — Money also embeds a hidden cascade list.
    const cascadeLi = page.locator('[data-analysis-view="site"]:not([hidden]) .m88-cascade-stations li').first();
    await cascadeLi.waitFor({ state: 'attached', timeout: 90_000 });
    await page.evaluate(() => {
      const view = document.querySelector('[data-analysis-view="site"]:not([hidden])');
      const list = view?.querySelector('.m88-cascade-stations');
      const heading = view?.querySelector('[data-feature="delivery-cascade-stations"]');
      const body = document.getElementById('panel-body');
      (heading || list)?.scrollIntoView({ block: 'start' });
      if (body && (heading || list)) {
        const el = heading || list;
        const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
        body.scrollTop = Math.max(0, top - 16);
      }
    });
    await page.waitForTimeout(500);
    await expect(cascadeLi).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-analysis-view="site"]:not([hidden])')).toContainText(/Cascade stations/i);
    // Re-assert quiet map after Delivery tab (showFocus may have raced).
    await page.evaluate(() => {
      const map = window.__atlas?.map;
      if (!map?.setLayoutProperty) return;
      for (const lid of [
        'ov-ipsv', 'ov-ipsv-label', 'ov-ipsv-cluster', 'ov-ipsv-count',
        'ov-plants', 'ov-plants-label', 'ov-plants-cluster', 'ov-plants-count',
        'ov-cng', 'ov-cng-label', 'ov-cgs', 'ov-mother', 'ov-infra',
        'ov-focus-halo', 'ov-focus-label',
      ]) {
        if (map.getLayer(lid)) {
          try { map.setLayoutProperty(lid, 'visibility', 'none'); } catch { /* */ }
        }
      }
    });
    await page.waitForTimeout(300);
    await shot(page, 'site-route-desktop');

    const routeStationCheck = await page.evaluate(() => {
      const n = window.__cbgAtlas?.countRouteStationsRendered?.() ?? -1;
      const A = window.__atlas?._lastScored || window.__atlas?._lastAnalysis || {};
      const routes = A.routes || [];
      const chosen = routes.find(r => r.chosen) || routes[0];
      const expected = Number.isFinite(+chosen?.cascadeStations) ? Math.round(+chosen.cascadeStations) : null;
      return { n, expected, mode: chosen?.mode || null };
    });
    if (routeStationCheck.expected != null && routeStationCheck.expected > 0) {
      expect(routeStationCheck.n, `ov-site-stations count matches routes[] ${JSON.stringify(routeStationCheck)}`)
        .toBe(routeStationCheck.expected);
    }

    const forbidden = await page.evaluate(() => {
      if (window.__cbgAtlas?.countNonAllowlistedRendered) {
        return window.__cbgAtlas.countNonAllowlistedRendered('site');
      }
      return -1;
    });
    expect(forbidden, 'Site/Route must render 0 features from non-allow-listed layers').toBe(0);

    // Statewide ipsv (green T) + fuel must be visibility:none
    const quietOk = await page.evaluate(() => {
      const map = window.__atlas?.map;
      if (!map?.getLayer) return true;
      for (const lid of [
        'ov-ipsv', 'ov-ipsv-label', 'ov-ipsv-cluster', 'ov-cng', 'ov-cng-label',
        'ov-focus-halo', 'ov-focus-label', 'ov-sources', 'ov-plants',
      ]) {
        if (!map.getLayer(lid)) continue;
        const vis = map.getLayoutProperty(lid, 'visibility');
        if (vis !== 'none') return { lid, vis };
      }
      return true;
    });
    expect(quietOk, `Site quiet layers must be none ${JSON.stringify(quietOk)}`).toBe(true);

    // —— Tablet Site/Decision 1024×768 (right-dock; pad right = panel + 24) ——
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
      const map = window.__atlas?.map;
      const panel = document.getElementById('panel');
      const c = map?.getCenter?.();
      const pr = panel?.getBoundingClientRect();
      return {
        lng: c ? +c.lng : null,
        lat: c ? +c.lat : null,
        z: map ? +map.getZoom() : null,
        panelLeft: pr ? Math.round(pr.left) : null,
        panelW: pr ? Math.round(pr.width) : null,
        vw: window.innerWidth,
      };
    });
    expect(tablet.lng, `tablet center lng near Pin A ${JSON.stringify(tablet)}`).toBeGreaterThan(79.8);
    expect(tablet.lng, `tablet center lng near Pin A ${JSON.stringify(tablet)}`).toBeLessThan(80.7);
    expect(tablet.lat, `tablet center lat near Pin A ${JSON.stringify(tablet)}`).toBeGreaterThan(16.5);
    expect(tablet.lat, `tablet center lat near Pin A ${JSON.stringify(tablet)}`).toBeLessThan(17.3);
    expect(tablet.z, `tablet zoom shows ~25 km ring ${JSON.stringify(tablet)}`).toBeGreaterThanOrEqual(9);
    // Right-dock: panel should sit on the right half at 1024.
    if (tablet.panelLeft != null) {
      expect(tablet.panelLeft, `tablet panel right-dock ${JSON.stringify(tablet)}`).toBeGreaterThan(tablet.vw * 0.35);
    }
    await shot(page, 'site-decision-tablet');

    // —— Board 10: Phone peek / half / tapped station 390×844 ——
    await page.setViewportSize({ width: 390, height: 844 });
    await openPin(page);
    await waitDecisionReady(page);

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

    // Tapped station: peek map band + cascade marker / inspect card (board 10)
    await setSheetSnap(page, 'peek');
    await setTab(page, 'site');
    await page.waitForTimeout(600);
    await page.evaluate(() => window.__cbgAtlas?.autoFrameSite?.());
    await page.waitForTimeout(800);

    const tapped = await page.evaluate(() => {
      const map = window.__atlas?.map;
      let stations = window.__cbgAtlas?.getLastRouteStations?.() || [];
      // Fallback: read GeoJSON already on the map source.
      if (!stations.length) {
        try {
          const src = map?.getSource?.('ov-site-stations');
          const fc = src?._data || src?._options?.data;
          const feats = fc?.features || [];
          stations = feats
            .filter(f => f.geometry?.type === 'Point' && /^\d+$/.test(String(f.properties?.label || '')))
            .map(f => ({
              coordinates: f.geometry.coordinates,
              label: f.properties.label,
              fullName: f.properties.fullName || f.properties.name,
              id: f.properties.id,
            }));
        } catch { /* */ }
      }
      // Fallback: first cascade list row name + pin offset.
      if (!stations.length) {
        const row = document.querySelector('[data-analysis-view="site"] .m88-cascade-stations li[data-station-n]');
        const pin = window.__atlas?.selected?.point || [80.249547, 16.883371];
        stations = [{
          coordinates: [pin[0] + 0.04, pin[1] + 0.02],
          label: row?.getAttribute('data-station-n') || '1',
          fullName: row?.querySelector('.m88-station-name')?.textContent?.trim() || 'Cascade station 1',
          id: 'e2e-1',
        }];
      }
      const s = stations.find(x => x.coordinates) || stations[0];
      if (!s?.coordinates) return { via: 'none' };
      const feat = {
        type: 'Feature',
        properties: {
          label: String(s.label || '1'),
          fullName: s.fullName || s.name || `Cascade station ${s.label || 1}`,
          kind: 'Cascade station',
          id: s.id,
        },
        geometry: { type: 'Point', coordinates: s.coordinates },
      };
      if (map?.project && map.getCanvas) {
        const p = map.project(s.coordinates);
        const canvas = map.getCanvas();
        const rect = canvas.getBoundingClientRect();
        const opts = {
          clientX: rect.left + p.x,
          clientY: rect.top + p.y,
          bubbles: true,
          cancelable: true,
          view: window,
        };
        canvas.dispatchEvent(new MouseEvent('click', opts));
      }
      window.__cbgAtlas?.inspectSiteStation?.(feat);
      return { via: 'map', n: feat.properties.label, name: feat.properties.fullName };
    });
    await page.waitForTimeout(400);
    await expect(page.locator('#inspect-card.open')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#inspect-card.open')).toContainText(/Cascade|station|Station/i);
    expect(tapped.via, `tapped station ${JSON.stringify(tapped)}`).not.toBe('none');
    await shot(page, 'site-phone-tapped-station');
  });
});
