/**
 * UI 9.4-S1.3 — one Playwright test per entry path × 5 viewports (a–m × 5) + d2.
 *
 * Counted paths:
 *   a search-place Penuganchiprolu
 *   b coords
 *   c map-click-analyse
 *   d feature-card-analyse (desktop plant card / phone tap marker)
 *   e saved-site addInitScript
 *   f direct-url
 *   g drag-pin ~2 km
 *   h compare-open
 *   i leave-and-pick-another
 *   j back-forward A/B
 *   k basemap-change
 *   l radius 25→15
 *   m close-reopen
 *   d2 Napier ON then site 2 → hex 0
 *
 * Extra ui-controls (do not count): expand/collapse; only approved skip below 1024 px.
 *
 * After every counted path: pin ≤50 m, Decision + score, Napier hex 0 except
 * explicit toggle, legend vs panel/sheet no intersect, header+tabs no overflow,
 * documentElement.scrollWidth ≤ innerWidth (widest element named), zero pageerror.
 */
import { test, expect } from '@playwright/test';
import { installSameOriginBypass } from './preview-bypass.js';

const PREVIEW = process.env.PREVIEW_URL || '';

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'laptop', width: 1280, height: 720 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'phone', width: 390, height: 844 },
  { name: 'phone-sm', width: 360, height: 780 },
];

/** Only approved skip: expand/collapse below 1024. */
const SKIP_EXPAND = {
  tablet: 'Expand/collapse only on desktop panel chrome (≥1024)',
  phone: 'Expand/collapse only on desktop panel chrome (≥1024)',
  'phone-sm': 'Expand/collapse only on desktop panel chrome (≥1024)',
};

const SITE_A = {
  id: 'e2e-saved-penuganchiprolu',
  name: 'E2E Penuganchiprolu',
  lat: 16.88711,
  lon: 80.24327,
  inputs: { tpd: 15 },
  updatedAt: '2026-12-15T00:00:00.000Z',
};
const SITE_B = {
  id: 'e2e-saved-madhira',
  name: 'E2E Madhira',
  lat: 16.918,
  lon: 80.366,
  inputs: { tpd: 12 },
  updatedAt: '2026-12-15T00:00:00.000Z',
};

const COORDS_A = '16.88711, 80.24327';
const COORDS_B = '16.918, 80.366';

async function waitAtlas(page) {
  await page.waitForFunction(
    () => !!(window.__atlas?.map && window.__cbgAtlas?.basemapTilesLoaded),
    null,
    { timeout: 120_000 },
  );
}

function attachPageErrors(page) {
  const pageErrors = [];
  page.__s11PageErrors = pageErrors;
  page.on('pageerror', (e) => {
    pageErrors.push(String(e?.message || e));
  });
  return pageErrors;
}

async function assertNoHorizontalOverflow(page) {
  const info = await page.evaluate(() => {
    const sw = document.documentElement.scrollWidth;
    const iw = window.innerWidth;
    if (sw <= iw + 1) return { ok: true, sw, iw };
    let worst = null;
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width <= iw + 1) continue;
      if (!worst || r.width > worst.w) {
        worst = {
          w: Math.round(r.width),
          tag: el.tagName,
          id: el.id || '',
          cls: (el.className && String(el.className).slice?.(0, 80)) || '',
        };
      }
    }
    return { ok: false, sw, iw, worst };
  });
  expect(
    info.ok,
    info.ok
      ? 'ok'
      : `horizontal overflow: scrollWidth ${info.sw} > innerWidth ${info.iw}`
        + (info.worst
          ? `; widest <${info.worst.tag}#${info.worst.id}.${info.worst.cls}> ≈${info.worst.w}px`
          : ''),
  ).toBe(true);
}

async function assertChromeNoHScroll(page) {
  const bad = await page.evaluate(() => {
    const iw = window.innerWidth;
    const sels = [
      '.product-header',
      'header.product-header',
      '.m88-tabs',
      '[data-m88-tabs]',
      '.m88-tabbar',
      '#panel .m88-tabs',
      '#panel .panel-topbar',
    ];
    const out = [];
    for (const sel of sels) {
      for (const el of document.querySelectorAll(sel)) {
        if (el.hidden || getComputedStyle(el).display === 'none') continue;
        const r = el.getBoundingClientRect();
        if (r.right > iw + 2 || r.width > iw + 2) {
          out.push(`${sel}#${el.id || ''} extends past viewport (right ${Math.round(r.right)} / w ${Math.round(r.width)} > ${iw})`);
          continue;
        }
        const ox = getComputedStyle(el).overflowX;
        const scrollsInternally = /auto|scroll|overlay/.test(ox);
        if (el.scrollWidth > el.clientWidth + 2 && !scrollsInternally) {
          out.push(`${sel}#${el.id || ''} scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth} (overflow-x:${ox})`);
        }
      }
    }
    return out;
  });
  expect(bad, bad.join(' | ') || 'ok').toEqual([]);
}

async function assertLegendNotOverPanel(page) {
  const hit = await page.evaluate(() => {
    const panel = document.getElementById('panel');
    if (!panel?.classList.contains('open') || panel.classList.contains('minimized')) {
      return { ok: false, reason: 'panel not open for legend vs panel check' };
    }
    const pr = panel.getBoundingClientRect();
    const legends = [
      ...document.querySelectorAll('.map-mode-legend:not([hidden]), #panel-map-legend:not([hidden])'),
    ].filter((el) => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0);
    if (!legends.length) return { ok: true, reason: 'no visible legend' };
    for (const el of legends) {
      if (panel.contains(el)) continue;
      const lr = el.getBoundingClientRect();
      const overlap = !(lr.right <= pr.left || lr.left >= pr.right || lr.bottom <= pr.top || lr.top >= pr.bottom);
      if (overlap) {
        return {
          ok: false,
          reason: `floating legend intersects panel (${el.id || el.className})`,
        };
      }
    }
    return { ok: true, reason: 'ok' };
  });
  expect(hit.ok, hit.reason).toBe(true);
}

async function assertPinWithin50m(page) {
  const info = await page.evaluate(() => {
    const toRad = (d) => (d * Math.PI) / 180;
    const haversineM = (a, b) => {
      const R = 6371000;
      const dLat = toRad(b[1] - a[1]);
      const dLon = toRad(b[0] - a[0]);
      const lat1 = toRad(a[1]);
      const lat2 = toRad(b[1]);
      const h = Math.sin(dLat / 2) ** 2
        + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
      return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
    };
    const site = window.__cbgAtlas?.getSitePin?.()
      || window.__atlas?.selected?.point
      || null;
    const expected = window.__atlas?._lastAnalysis?.pt
      || window.__atlas?.selected?.point
      || site;
    if (!expected || !site || !Number.isFinite(+expected[0]) || !Number.isFinite(+site[0])) {
      return { ok: false, reason: 'missing expected/site pin coordinates', expected, site };
    }
    const m = haversineM(expected, site);
    return { ok: m <= 50, m, expected, site };
  });
  expect(info.ok, info.reason || `pin ${info.m?.toFixed?.(1)} m from site (>50 m)`).toBe(true);
}

async function seedSavedSites(page, sites) {
  await page.addInitScript((rows) => {
    localStorage.setItem('cbg-atlas:userSites', JSON.stringify(rows));
  }, sites);
}

async function clearUiPrefs(page) {
  await page.addInitScript(() => {
    for (const k of [...Object.keys(localStorage)]) {
      if (/basemap|panelExpanded|visible/i.test(k)) localStorage.removeItem(k);
    }
  });
}

async function gotoAtlas(page) {
  await installSameOriginBypass(page);
  await clearUiPrefs(page);
  await page.goto(PREVIEW || '/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await waitAtlas(page);
}

/**
 * Shared post-path assertion (S1.3):
 * Decision + numeric score · pin ≤50 m · Napier hex 0 · legend vs panel ·
 * header/tabs · document overflow · zero pageerror.
 */
async function assertSiteState(page, { expectNapierOn = false } = {}) {
  const pageErrors = page.__s11PageErrors;
  if (pageErrors) {
    expect(pageErrors, `pageerror: ${pageErrors.join(' | ')}`).toEqual([]);
  }
  await assertNoHorizontalOverflow(page);
  await raiseSheetIfNeeded(page);
  await clickTab(page, 'decision');
  await expect(page.locator('#panel.open')).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('[data-analysis-view="decision"]')).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole('button', { name: 'Decision' }).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => {
    const view = document.querySelector('[data-analysis-view="decision"]');
    const body = view?.textContent || '';
    if (/Checking live sources/i.test(body) || /checking every source/i.test(body)) return false;
    const gauge = document.querySelector('[data-feature="decision-gauge-score"]');
    const peek = document.querySelector('.m88-peek-score');
    const text = `${gauge?.textContent || ''} ${peek?.textContent || ''}`;
    return !!(gauge && /\d/.test(text));
  }, null, { timeout: 180_000 });
  await raiseSheetIfNeeded(page);
  await clickTab(page, 'decision');
  await expect(page.locator('[data-feature="decision-gauge-score"]')).toBeVisible({ timeout: 15_000 });
  const scoreText = await page.locator('[data-feature="decision-gauge-score"]').innerText();
  expect(scoreText, 'Decision score must be numeric').toMatch(/\d/);
  await assertChromeNoHScroll(page);
  await assertLegendNotOverPanel(page);
  await assertPinWithin50m(page);
  if (expectNapierOn) {
    await page.waitForFunction(() => {
      const vis = !!window.__atlas?.visible?._napierLand;
      if (!vis) return false;
      const hex = window.__cbgAtlas?.queryRenderedNapierHexCount?.() ?? 0;
      const src = window.__cbgAtlas?.napierHexFeatureCount?.() ?? 0;
      return hex > 0 || src > 0;
    }, null, { timeout: 90_000 });
  } else {
    const hex = await page.evaluate(() => window.__cbgAtlas?.queryRenderedNapierHexCount?.() ?? 0);
    expect(hex, 'Napier hex must be 0 after this entry path').toBe(0);
  }
}

async function raiseSheetIfNeeded(page) {
  const sheet = await page.evaluate(() => document.body.classList.contains('m88-sheet-mode')
    && document.getElementById('panel')?.classList.contains('open'));
  if (!sheet) return;
  const raised = async () => page.evaluate(() => {
    const s = document.getElementById('panel')?.dataset?.sheetSnap;
    const tabs = document.querySelector('[data-m88-tab="decision"]');
    const tabBox = tabs?.getBoundingClientRect();
    return (s === 'half' || s === 'full') && !!tabBox && tabBox.height > 0 && tabBox.width > 0;
  });
  if (await raised()) return;
  // Grab tap is the on-screen peek→half control (S1.2). Peek can sit below the fold on 360–390.
  const grab = page.locator('#panel.open .grab').first();
  await expect(grab).toBeVisible({ timeout: 15_000 });
  await grab.click();
  const afterGrab = await raised();
  if (!afterGrab) {
    const peek = page.locator('#panel.open .m88-peek').first();
    await expect(peek).toBeVisible({ timeout: 10_000 });
    await peek.click();
  }
  await page.waitForFunction(() => {
    const s = document.getElementById('panel')?.dataset?.sheetSnap;
    const tabs = document.querySelector('[data-m88-tab="decision"]');
    const tabBox = tabs?.getBoundingClientRect();
    return (s === 'half' || s === 'full') && !!tabBox && tabBox.height > 0;
  }, null, { timeout: 10_000 });
}

async function clickTab(page, tab) {
  await raiseSheetIfNeeded(page);
  const btn = page.locator(`[data-m88-tab="${tab}"]`).first();
  await expect(btn).toBeVisible({ timeout: 30_000 });
  const already = await page.evaluate((t) => {
    const el = document.querySelector(`[data-m88-tab="${t}"]`);
    return el?.getAttribute('aria-current') === 'page';
  }, tab);
  if (!already) await btn.click();
  await page.waitForFunction((t) => {
    const panel = document.querySelector(`[data-analysis-view="${t}"]`);
    return !!(panel && !panel.hidden && getComputedStyle(panel).display !== 'none');
  }, tab, { timeout: 30_000 });
}

async function waitAnalysisOpen(page) {
  await expect(page.locator('#panel.open')).toBeVisible({ timeout: 120_000 });
  await page.locator('#panel.open .m88-shell, #panel.open .m88-peek').first()
    .waitFor({ state: 'attached', timeout: 120_000 });
}

async function searchPlace(page, name) {
  await page.locator('#q').fill(name);
  // CBG records can match the same string; wait for the Places group from /api/search.
  await expect(page.locator('#results.show .res-h').filter({ hasText: 'Places & addresses' }))
    .toBeVisible({ timeout: 60_000 });
  const place = page.locator('#results.show button.res').filter({ hasText: '⌖' })
    .filter({ hasText: new RegExp(name, 'i') }).first();
  await expect(place).toBeVisible({ timeout: 15_000 });
  await place.click();
  await waitAnalysisOpen(page);
}

async function searchCoords(page, q) {
  await page.locator('#q').fill(q);
  await expect(page.locator('#results.show .res-h').filter({ hasText: 'Coordinates' }))
    .toBeVisible({ timeout: 15_000 });
  await page.locator('#results.show button.res').first().click();
  await waitAnalysisOpen(page);
}

async function dismissWelcomeExplore(page) {
  await page.locator('#btn-explore-map').click();
  await expect(page.locator('#welcome')).toBeHidden({ timeout: 15_000 });
}

async function flyToPlantMarker(page, which = 0) {
  return page.evaluate((idx) => {
    const map = window.__atlas?.map;
    const plants = (window.__atlas?.raw?.plants?.features || []).filter((f) => {
      const [lon, lat] = f.geometry?.coordinates || [];
      return Number.isFinite(lon) && Number.isFinite(lat)
        && lon > 79.8 && lon < 81.2 && lat > 16.4 && lat < 17.4;
    });
    const f = plants[Math.min(idx, Math.max(0, plants.length - 1))] || plants[0];
    if (!map || !f) return null;
    const [lon, lat] = f.geometry.coordinates;
    map.easeTo({ center: [lon, lat], zoom: 13.2, duration: 0, padding: { top: 48, bottom: 220, left: 24, right: 24 } });
    map.resize?.();
    const plantLayer = ['ov-plants', 'ov-plants-casing', 'ov-plants-outline'].filter((id) => map.getLayer?.(id));
    const pt = map.project([lon, lat]);
    const rendered = plantLayer.length
      ? (map.queryRenderedFeatures?.(pt, { layers: plantLayer }) || [])
          .filter((x) => x.geometry?.type === 'Point' && !x.properties?.cluster)
      : [];
    const hit = rendered.find((x) => String(x.properties?.id) === String(f.properties?.id)) || rendered[0];
    const use = hit || f;
    const [uLon, uLat] = use.geometry.coordinates;
    const p = map.project([uLon, uLat]);
    const rect = map.getCanvas().getBoundingClientRect();
    return {
      x: rect.left + p.x,
      y: rect.top + p.y,
      lon: uLon,
      lat: uLat,
      id: String(use.properties?.id || f.properties?.id || ''),
      clustered: !!(hit && hit.properties?.cluster),
      inCanvas: p.x >= 0 && p.y >= 0 && p.x <= rect.width && p.y <= rect.height,
      renderedHit: !!hit,
    };
  }, which);
}

async function mapMouseClick(page, x, y) {
  await page.mouse.click(x, y);
}

async function cameraTo(page, lon, lat, zoom = 13) {
  await page.evaluate(([lo, la, z]) => {
    const map = window.__atlas?.map;
    if (!map) throw new Error('map missing');
    map.easeTo({
      center: [lo, la],
      zoom: z,
      duration: 0,
      padding: { top: 48, bottom: 220, left: 24, right: 24 },
    });
    map.resize?.();
  }, [lon, lat, zoom]);
  await page.waitForFunction(() => {
    const map = window.__atlas?.map;
    return !!(map && (typeof map.isMoving !== 'function' || !map.isMoving()));
  }, null, { timeout: 10_000 });
  await page.waitForTimeout(800);
}

async function screenPoint(page, lon, lat) {
  return page.evaluate(([lo, la]) => {
    const map = window.__atlas?.map;
    if (!map) throw new Error('map missing');
    const p = map.project([lo, la]);
    const rect = map.getCanvas().getBoundingClientRect();
    return { x: rect.left + p.x, y: rect.top + p.y, inCanvas: p.x >= 8 && p.y >= 8 && p.x <= rect.width - 8 && p.y <= rect.height - 8 };
  }, [lon, lat]);
}

/** Click empty map near lon/lat; offset if a feature occupies the exact pixel. */
async function clickEmptyMapNear(page, lon, lat, { waitAnalysis = true } = {}) {
  await cameraTo(page, lon, lat, 13.4);
  await page.waitForFunction(([lo, la]) => {
    const map = window.__atlas?.map;
    if (!map || (typeof map.isMoving === 'function' && map.isMoving())) return false;
    const p = map.project([lo, la]);
    const rect = map.getCanvas().getBoundingClientRect();
    const panel = document.getElementById('panel');
    const sheet = document.body.classList.contains('m88-sheet-mode') && panel?.classList.contains('open')
      ? panel.getBoundingClientRect()
      : null;
    const maxY = sheet ? Math.min(rect.height - 8, sheet.top - rect.top - 12) : rect.height - 8;
    return p.x >= 8 && p.y >= 8 && p.x <= rect.width - 8 && p.y <= maxY;
  }, [lon, lat], { timeout: 10_000 });
  const target = await page.evaluate(([lo, la]) => {
    const map = window.__atlas?.map;
    if (!map) throw new Error('map missing');
    const layers = (map.getStyle()?.layers || []).map((l) => l.id)
      .filter((id) => /^(ov-|measure-|draw-)/.test(id) && map.getLayer(id));
    const offsets = [[0, 0], [28, 0], [-28, 0], [0, 28], [0, -28], [40, 40], [-40, 24]];
    const origin = map.project([lo, la]);
    const rect = map.getCanvas().getBoundingClientRect();
    const panel = document.getElementById('panel');
    const sheet = document.body.classList.contains('m88-sheet-mode') && panel?.classList.contains('open')
      ? panel.getBoundingClientRect()
      : null;
    const maxY = sheet ? Math.min(rect.height - 8, sheet.top - rect.top - 12) : rect.height - 8;
    for (const [dx, dy] of offsets) {
      const px = origin.x + dx;
      const py = origin.y + dy;
      if (px < 8 || py < 8 || px > rect.width - 8 || py > maxY) continue;
      const hits = layers.length
        ? (map.queryRenderedFeatures([px, py], { layers }) || []).filter((f) => !f.properties?.cluster)
        : [];
      if (hits.length) continue;
      const ll = map.unproject([px, py]);
      return { x: rect.left + px, y: rect.top + py, lon: ll.lng, lat: ll.lat };
    }
    return { x: rect.left + origin.x, y: rect.top + origin.y, lon: lo, lat: la };
  }, [lon, lat]);
  await mapMouseClick(page, target.x, target.y);
  if (waitAnalysis) await waitAnalysisOpen(page);
  return target;
}

async function clickAnalyseIfFeatureCard(page) {
  const shell = page.locator('#panel.open .m88-shell, #panel.open .m88-peek').first();
  const analyse = page.locator('#panel.open button.wide[data-act="analyse"], #panel.open button.act[data-act="analyse"]').first();
  await expect(page.locator('#panel.open')).toBeVisible({ timeout: 30_000 });
  const hasShell = await shell.count();
  if (hasShell) return;
  await expect(analyse).toBeVisible({ timeout: 15_000 });
  await analyse.click();
  await waitAnalysisOpen(page);
}

/**
 * Desktop: plant in explore-rail opens feature card → Analyse.
 * Phone / phone-sm: tap plant marker on the map.
 */
async function openPlantAnalyse(page, { which = 0 } = {}) {
  const w = page.viewportSize()?.width || 1440;
  if (w >= 640) {
    // Zoom out until the requested plant is in the explore rail (tablet width can clip site 2).
    for (const zoom of [11.2, 10.4, 9.6, 8.8]) {
      await page.evaluate((z) => {
        window.__atlas?.map?.easeTo?.({ center: [80.3, 16.9], zoom: z, duration: 0 });
      }, zoom);
      await page.waitForTimeout(900);
      const n = await page.locator('#explore-rail .explore-plant').count();
      if (n > which) break;
    }
    const plant = page.locator('#explore-rail .explore-plant').nth(which);
    await expect(plant).toBeVisible({ timeout: 30_000 });
    await plant.click();
    const analyse = page.locator('#panel.open button.wide[data-act="analyse"], #panel.open button.act[data-act="analyse"]').first();
    await expect(analyse).toBeVisible({ timeout: 30_000 });
    await analyse.click();
    await waitAnalysisOpen(page);
    return;
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    if (await page.locator('[data-leave="cancel"]').count()) {
      await page.locator('[data-leave="cancel"]').first().click();
    }
    if (await page.locator('#panel.open').count()) {
      await page.locator('#panel-close').click();
      await expect(page.locator('#panel.open')).toHaveCount(0);
    }

    const pt = await flyToPlantMarker(page, which + (attempt > 2 ? attempt - 2 : 0));
    expect(pt, `plant marker on map (attempt ${attempt})`).toBeTruthy();
    expect(pt.inCanvas, `plant screen point in canvas (attempt ${attempt})`).toBe(true);
    await page.waitForTimeout(700);
    await mapMouseClick(page, pt.x, pt.y);
    const analyse = page.locator('#panel.open button.wide[data-act="analyse"], #panel.open button.act[data-act="analyse"]').first();
    await expect(page.locator('#panel.open')).toBeVisible({ timeout: 15_000 });
    const analyseCount = await analyse.count();
    if (analyseCount) {
      await expect(analyse).toBeVisible({ timeout: 10_000 });
      await analyse.click();
      await waitAnalysisOpen(page);
      return;
    }
  }
  throw new Error('plant feature card Analyse not found after map taps');
}

async function pinDistanceM(page, lon, lat) {
  return page.evaluate(([lo, la]) => {
    const site = window.__cbgAtlas?.getSitePin?.() || window.__atlas?.selected?.point;
    if (!site) return null;
    const toRad = (d) => (d * Math.PI) / 180;
    const R = 6371000;
    const dLat = toRad(site[1] - la);
    const dLon = toRad(site[0] - lo);
    const h = Math.sin(dLat / 2) ** 2
      + Math.cos(toRad(la)) * Math.cos(toRad(site[1])) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }, [lon, lat]);
}

async function waitPinNear(page, lon, lat, maxM = 80) {
  await page.waitForFunction(({ lo, la, max }) => {
    const site = window.__cbgAtlas?.getSitePin?.() || window.__atlas?.selected?.point;
    if (!site) return false;
    const toRad = (d) => (d * Math.PI) / 180;
    const R = 6371000;
    const dLat = toRad(site[1] - la);
    const dLon = toRad(site[0] - lo);
    const h = Math.sin(dLat / 2) ** 2
      + Math.cos(toRad(la)) * Math.cos(toRad(site[1])) * Math.sin(dLon / 2) ** 2;
    const m = 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
    return m <= max;
  }, { lo: lon, la: lat, max: maxM }, { timeout: 60_000 });
}

async function openLayersDrawer(page) {
  const layersMenu = page.locator('#quick-layers');
  const isOpen = await layersMenu.evaluate((el) => el.open);
  if (!isOpen) await page.locator('#quick-layers > summary').click();
  await page.locator('#btn-layers').click();
  await expect(page.locator('#layers.open')).toBeVisible({ timeout: 15_000 });
}

const PATHS = [
  {
    id: 'a',
    name: 'a search-place Penuganchiprolu',
    run: async (page) => {
      await gotoAtlas(page);
      await searchPlace(page, 'Penuganchiprolu');
      await assertSiteState(page);
    },
  },
  {
    id: 'b',
    name: 'b coords',
    run: async (page) => {
      await gotoAtlas(page);
      await searchCoords(page, COORDS_A);
      await waitPinNear(page, SITE_A.lon, SITE_A.lat);
      await assertSiteState(page);
    },
  },
  {
    id: 'c',
    name: 'c map-click-analyse',
    run: async (page) => {
      await gotoAtlas(page);
      await dismissWelcomeExplore(page);
      await clickEmptyMapNear(page, SITE_A.lon, SITE_A.lat);
      await assertSiteState(page);
    },
  },
  {
    id: 'd',
    name: 'd feature-card-analyse',
    run: async (page) => {
      await gotoAtlas(page);
      await dismissWelcomeExplore(page);
      await openPlantAnalyse(page, { which: 0 });
      await assertSiteState(page);
    },
  },
  {
    id: 'e',
    name: 'e saved-site addInitScript',
    run: async (page) => {
      await installSameOriginBypass(page);
      await seedSavedSites(page, [SITE_A]);
      await clearUiPrefs(page);
      await page.goto(PREVIEW || '/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
      await waitAtlas(page);
      await dismissWelcomeExplore(page);
      await cameraTo(page, SITE_A.lon, SITE_A.lat, 14);
      const screen = await screenPoint(page, SITE_A.lon, SITE_A.lat);
      expect(screen.inCanvas, 'saved-site pin in canvas').toBe(true);
      await mapMouseClick(page, screen.x, screen.y);
      await expect(page.locator('#panel.open')).toBeVisible({ timeout: 30_000 });
      await clickAnalyseIfFeatureCard(page);
      await waitPinNear(page, SITE_A.lon, SITE_A.lat);
      await assertSiteState(page);
    },
  },
  {
    id: 'f',
    name: 'f direct-url',
    run: async (page) => {
      await installSameOriginBypass(page);
      await clearUiPrefs(page);
      const base = PREVIEW || '/';
      const url = new URL(base, 'http://127.0.0.1');
      url.searchParams.set('site', `${SITE_A.lat},${SITE_A.lon}`);
      const href = PREVIEW ? url.toString() : `/?site=${SITE_A.lat},${SITE_A.lon}`;
      await page.goto(href, { waitUntil: 'domcontentloaded', timeout: 120_000 });
      await waitAtlas(page);
      await waitAnalysisOpen(page);
      await waitPinNear(page, SITE_A.lon, SITE_A.lat);
      await assertSiteState(page);
    },
  },
  {
    id: 'g',
    name: 'g drag-pin ~2 km',
    run: async (page) => {
      await gotoAtlas(page);
      await searchCoords(page, COORDS_A);
      await waitPinNear(page, SITE_A.lon, SITE_A.lat);
      // Zoom in so ~2 km is a clear drag (small zooms only move a few pixels).
      // Re-apply if a late site-mode frame resets the camera.
      for (let i = 0; i < 6; i++) {
        await cameraTo(page, SITE_A.lon, SITE_A.lat, 14.2);
        await page.waitForTimeout(700);
        const z = await page.evaluate(() => window.__atlas?.map?.getZoom?.() || 0);
        if (z >= 12.8) break;
      }
      await page.waitForFunction(() => (window.__atlas?.map?.getZoom?.() || 0) >= 12.8, null, { timeout: 10_000 });
      const marker = page.locator('.maplibregl-marker .drop-pin, .drop-pin').first();
      await expect(marker).toBeVisible({ timeout: 15_000 });
      const box = await marker.boundingBox();
      expect(box, 'drop-pin bbox').toBeTruthy();
      const dest = await page.evaluate(() => {
        const map = window.__atlas?.map;
        const pin = window.__cbgAtlas?.getSitePin?.() || window.__atlas?.selected?.point;
        if (!map || !pin) throw new Error('pin missing for drag');
        const dlon = 2 / (111.32 * Math.cos(pin[1] * Math.PI / 180));
        const dlat = 2 / 111.32;
        const from = map.project(pin);
        const rect = map.getCanvas().getBoundingClientRect();
        const panel = document.getElementById('panel');
        const sheet = document.body.classList.contains('m88-sheet-mode') && panel?.classList.contains('open')
          ? panel.getBoundingClientRect()
          : null;
        const maxY = sheet
          ? Math.min(rect.height - 36, sheet.top - rect.top - 24)
          : rect.height - 36;
        const onMap = (to) => to.x > 36 && to.y > 36 && to.x < rect.width - 56 && to.y < maxY;
        const candidates = [
          [pin[0] + dlon, pin[1]],
          [pin[0] - dlon, pin[1]],
          [pin[0], pin[1] + dlat],
          [pin[0], pin[1] - dlat],
        ];
        for (const c of candidates) {
          const to = map.project(c);
          if (onMap(to)) {
            return {
              x: rect.left + to.x,
              y: rect.top + to.y,
              span: Math.hypot(to.x - from.x, to.y - from.y),
              zoom: map.getZoom(),
            };
          }
        }
        // Clamp onto the unobscured map if every 2 km neighbour is clipped.
        const east = map.project(candidates[0]);
        const x = Math.min(rect.width - 56, Math.max(36, east.x));
        const y = Math.min(maxY, Math.max(36, east.y));
        return {
          x: rect.left + x,
          y: rect.top + y,
          span: Math.hypot(x - from.x, y - from.y),
          zoom: map.getZoom(),
        };
      });
      expect(dest.span, `2 km drag should span >40 px at z${dest.zoom}`).toBeGreaterThan(40);
      const startX = box.x + box.width / 2;
      const startY = box.y + 8;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(dest.x, dest.y - (box.height - 8), { steps: 24 });
      await page.mouse.up();
      await page.waitForFunction(({ lon, lat }) => {
        const site = window.__cbgAtlas?.getSitePin?.() || window.__atlas?.selected?.point;
        if (!site) return false;
        const toRad = (d) => (d * Math.PI) / 180;
        const R = 6371000;
        const dLat = toRad(site[1] - lat);
        const dLon = toRad(site[0] - lon);
        const h = Math.sin(dLat / 2) ** 2
          + Math.cos(toRad(lat)) * Math.cos(toRad(site[1])) * Math.sin(dLon / 2) ** 2;
        return 2 * R * Math.asin(Math.min(1, Math.sqrt(h))) > 400;
      }, { lon: SITE_A.lon, lat: SITE_A.lat }, { timeout: 20_000 });
      await waitAnalysisOpen(page);
      await assertSiteState(page);
    },
  },
  {
    id: 'h',
    name: 'h compare-open',
    run: async (page) => {
      await installSameOriginBypass(page);
      await seedSavedSites(page, [SITE_A, SITE_B]);
      await clearUiPrefs(page);
      await page.goto(PREVIEW || '/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
      await waitAtlas(page);
      await searchCoords(page, COORDS_A);
      await clickTab(page, 'compare');
      await expect(page.locator('[data-analysis-view="compare"]')).toBeVisible({ timeout: 30_000 });
      await assertSiteState(page);
    },
  },
  {
    id: 'i',
    name: 'i leave-and-pick-another',
    run: async (page) => {
      await gotoAtlas(page);
      await searchCoords(page, COORDS_A);
      await waitPinNear(page, SITE_A.lon, SITE_A.lat);
      await clickEmptyMapNear(page, SITE_B.lon, SITE_B.lat, { waitAnalysis: false });
      const leave = page.locator('[data-leave="analyse"]');
      await expect(leave).toBeVisible({ timeout: 15_000 });
      await leave.click();
      await waitAnalysisOpen(page);
      await page.waitForFunction(({ lon, lat }) => {
        const site = window.__cbgAtlas?.getSitePin?.() || window.__atlas?.selected?.point;
        if (!site) return false;
        const toRad = (d) => (d * Math.PI) / 180;
        const R = 6371000;
        const dLat = toRad(site[1] - lat);
        const dLon = toRad(site[0] - lon);
        const h = Math.sin(dLat / 2) ** 2
          + Math.cos(toRad(lat)) * Math.cos(toRad(site[1])) * Math.sin(dLon / 2) ** 2;
        return 2 * R * Math.asin(Math.min(1, Math.sqrt(h))) > 5000;
      }, { lon: SITE_A.lon, lat: SITE_A.lat }, { timeout: 30_000 });
      await assertSiteState(page);
    },
  },
  {
    id: 'j',
    name: 'j back-forward A/B',
    run: async (page) => {
      await gotoAtlas(page);
      await searchCoords(page, COORDS_A);
      await waitPinNear(page, SITE_A.lon, SITE_A.lat);
      await searchCoords(page, COORDS_B);
      await waitPinNear(page, SITE_B.lon, SITE_B.lat);
      await page.goBack();
      await waitAtlas(page);
      await waitAnalysisOpen(page);
      await waitPinNear(page, SITE_A.lon, SITE_A.lat);
      await page.goForward();
      await waitAtlas(page);
      await waitAnalysisOpen(page);
      await waitPinNear(page, SITE_B.lon, SITE_B.lat);
      await assertSiteState(page);
    },
  },
  {
    id: 'k',
    name: 'k basemap-change',
    run: async (page) => {
      await gotoAtlas(page);
      await searchCoords(page, COORDS_A);
      await waitPinNear(page, SITE_A.lon, SITE_A.lat);
      await openLayersDrawer(page);
      const light = page.locator('#layers.open [data-bm="light"]').first();
      await expect(light).toBeVisible({ timeout: 15_000 });
      await light.click();
      await page.waitForFunction(() => window.__atlas?.basemap === 'light', null, { timeout: 30_000 });
      await page.waitForFunction(() => window.__cbgAtlas?.basemapTilesLoaded?.() === true, null, { timeout: 60_000 });
      await page.locator('#layers-close').click();
      await expect(page.locator('#layers.open')).toHaveCount(0);
      await waitPinNear(page, SITE_A.lon, SITE_A.lat);
      await assertSiteState(page);
    },
  },
  {
    id: 'l',
    name: 'l radius 25→15',
    run: async (page) => {
      await gotoAtlas(page);
      await searchCoords(page, COORDS_A);
      await waitPinNear(page, SITE_A.lon, SITE_A.lat);
      await clickTab(page, 'site');
      const radius = page.locator('[data-m88-radius]').first();
      await expect(radius).toBeVisible({ timeout: 15_000 });
      await expect(radius).toHaveValue('25');
      await radius.selectOption('15');
      await expect(radius).toHaveValue('15');
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-m88-radius]');
        return el && el.value === '15';
      }, null, { timeout: 15_000 });
      await assertSiteState(page);
    },
  },
  {
    id: 'm',
    name: 'm close-reopen',
    run: async (page) => {
      await gotoAtlas(page);
      await searchCoords(page, COORDS_A);
      await waitPinNear(page, SITE_A.lon, SITE_A.lat);
      await page.locator('#panel-close').click();
      await expect(page.locator('#panel.open')).toHaveCount(0);
      await searchCoords(page, COORDS_A);
      await waitPinNear(page, SITE_A.lon, SITE_A.lat);
      await assertSiteState(page);
    },
  },
];

const PATH_D2 = {
  id: 'd2',
  name: 'd2 Napier ON then feature-card to site 2 → hex 0',
  run: async (page) => {
    await gotoAtlas(page);
    await searchCoords(page, COORDS_A);
    await clickTab(page, 'supply');
    await page.locator('[data-m88-action="toggle-napier-land"]').first().click();
    await page.waitForFunction(() => !!window.__atlas?.visible?._napierLand, null, { timeout: 10_000 });
    await page.locator('#panel-close').click();
    await expect(page.locator('#panel.open')).toHaveCount(0);
    await openPlantAnalyse(page, { which: 1 });
    await assertSiteState(page);
    expect(await page.evaluate(() => !!window.__atlas?.visible?._napierLand)).toBe(false);
  },
};

test.describe('UI 9.4-S1.3 entry paths a–m × viewports', () => {
  for (const vp of VIEWPORTS) {
    for (const path of PATHS) {
      test(`${vp.name}: ${path.name}`, async ({ page }) => {
        test.setTimeout(300_000);
        const pageErrors = attachPageErrors(page);
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await path.run(page);
        expect(pageErrors, `pageerror end of path: ${pageErrors.join(' | ')}`).toEqual([]);
        await assertNoHorizontalOverflow(page);
      });
    }

    test(`${vp.name}: ${PATH_D2.name}`, async ({ page }) => {
      test.setTimeout(300_000);
      const pageErrors = attachPageErrors(page);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await PATH_D2.run(page);
      expect(pageErrors, `pageerror end of d2: ${pageErrors.join(' | ')}`).toEqual([]);
      await assertNoHorizontalOverflow(page);
    });
  }
});

test.describe('UI 9.4-S1.3 ui-controls (not counted)', () => {
  for (const vp of VIEWPORTS) {
    test(`${vp.name}: expand/collapse panel`, async ({ page }) => {
      test.setTimeout(300_000);
      const skipReason = SKIP_EXPAND[vp.name];
      if (skipReason) test.skip(true, skipReason);
      const pageErrors = attachPageErrors(page);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await gotoAtlas(page);
      await searchCoords(page, COORDS_A);
      await page.locator('#panel-expand').click();
      await expect(page.locator('#panel.expanded')).toBeVisible({ timeout: 10_000 });
      await page.locator('#panel-expand').click();
      await expect(page.locator('#panel.open:not(.expanded)')).toBeVisible({ timeout: 10_000 });
      await assertSiteState(page);
      expect(pageErrors, `pageerror end of expand/collapse: ${pageErrors.join(' | ')}`).toEqual([]);
    });
  }
});
