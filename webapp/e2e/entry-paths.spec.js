/**
 * UI 9.4-S1.2 — one Playwright test per entry path × 5 viewports (13×5) + d2.
 *
 * Exact path ids a–m + d2 only:
 *   a Just explore
 *   b Find a location (start search)
 *   c Search → result → Analyse panel
 *   d Feature card Analyse (plant list / inspect)
 *   e Tools “Analyse this spot”
 *   f Inspect “Analyse here instead”
 *   g Saved site
 *   h Layers panel Napier land checkbox
 *   i Minimise / restore panel
 *   j Expand / collapse panel (desktop)
 *   k Leave analysis / close panel
 *   l Compare tab
 *   m Tab Decision → Supply (Napier toggle host)
 *   d2 Napier ON then feature-card to site 2 → hex 0
 *
 * Phone / phone-sm for d and d2: tap plant marker on the map (not explore rail).
 * Only approved SKIP: expand/collapse (j) below 1024.
 */
import { test, expect } from '@playwright/test';

const PREVIEW = process.env.PREVIEW_URL || '';

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'laptop', width: 1280, height: 720 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'phone', width: 390, height: 844 },
  { name: 'phone-sm', width: 360, height: 780 },
];

/** Only approved skip: expand/collapse below 1024. */
const SKIP = {
  j: {
    tablet: 'Expand/collapse only on desktop panel chrome (≥1024)',
    phone: 'Expand/collapse only on desktop panel chrome (≥1024)',
    'phone-sm': 'Expand/collapse only on desktop panel chrome (≥1024)',
  },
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

/**
 * Header / tab strips: must not extend past the viewport (page overflow).
 * Internal tab scrolling is OK only when the scroller itself fits in the viewport
 * and overflow-x is auto/scroll/overlay.
 */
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

/** Legend bbox must not intersect the open panel/sheet bbox. */
async function assertLegendNotOverPanel(page) {
  const hit = await page.evaluate(() => {
    const panel = document.getElementById('panel');
    if (!panel?.classList.contains('open') || panel.classList.contains('minimized')) {
      return { ok: true, reason: 'panel not open' };
    }
    const pr = panel.getBoundingClientRect();
    const legends = [
      ...document.querySelectorAll('.map-mode-legend:not([hidden]), #panel-map-legend:not([hidden])'),
    ].filter((el) => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0);
    if (!legends.length) return { ok: true, reason: 'no visible legend' };
    for (const el of legends) {
      // In-panel legend lives inside #panel — intersection is expected; skip those.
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

/**
 * Pin within 50 m of the analysis site point (haversine).
 * Uses __cbgAtlas / __atlas selected point vs map pin / sitePt.
 */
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
    try {
      localStorage.setItem('cbg-atlas:userSites', JSON.stringify(rows));
    } catch {
      // Quota / private mode — later asserts FAIL if site cannot open.
    }
  }, sites);
}

async function clearUiPrefs(page) {
  await page.addInitScript(() => {
    try {
      for (const k of [...Object.keys(localStorage)]) {
        if (/basemap|panelExpanded|visible/i.test(k)) localStorage.removeItem(k);
      }
    } catch {
      // Pref clear is best-effort.
    }
  });
}

async function gotoAtlas(page) {
  await clearUiPrefs(page);
  await page.goto(PREVIEW || '/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await waitAtlas(page);
}

/**
 * Shared post-path assertion (S1.2):
 * zero pageerror · documentElement.scrollWidth ≤ innerWidth · header/tabs no h-scroll ·
 * legend vs panel non-intersect · pin ≤ 50 m · site panel / Napier hex as requested.
 */
async function assertSiteState(page, {
  exploreOnly = false,
  allowWelcome = false,
  expectNapierOn = false,
  expectEvidence = false,
  expectClosed = false,
} = {}) {
  const pageErrors = page.__s11PageErrors;
  if (pageErrors) {
    expect(pageErrors, `pageerror: ${pageErrors.join(' | ')}`).toEqual([]);
  }
  await assertNoHorizontalOverflow(page);
  await assertChromeNoHScroll(page);

  if (exploreOnly) {
    if (!allowWelcome) {
      await expect(page.locator('#welcome')).toBeHidden({ timeout: 15_000 });
    }
    const mode = await page.evaluate(() => {
      const api = window.__cbgAtlas;
      return api?.getMapMode?.() || window.__atlas?.mapMode || null;
    });
    if (mode != null) expect(mode).toBe('explore');
    return;
  }
  if (expectClosed) {
    await expect(page.locator('#panel.open')).toHaveCount(0);
    return;
  }
  await expect(page.locator('#panel.open')).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('#panel.open .m88-shell, #panel.open .m88-peek').first())
    .toBeAttached({ timeout: 120_000 });
  await assertLegendNotOverPanel(page);
  await assertPinWithin50m(page);
  if (expectNapierOn) {
    // Below z12 Napier uses smooth fill; hex cells appear from z12. Either
    // rendered hex, source feature count, or the site toggle proves ON.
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
  if (expectEvidence) {
    await expect(page.locator('[data-feature="decision-gauge-evidence"]'))
      .toContainText(/0\/11/, { timeout: 180_000 });
  }
}

/** Sheet mode (phone / tablet portrait): drag `.grab` up so tabs leave peek. */
async function raiseSheetIfNeeded(page) {
  const sheet = await page.evaluate(() => document.body.classList.contains('m88-sheet-mode')
    && document.getElementById('panel')?.classList.contains('open'));
  if (!sheet) return;
  const snap = await page.evaluate(() => document.getElementById('panel')?.dataset?.sheetSnap || '');
  if (snap === 'half' || snap === 'full') return;
  const grab = page.locator('#panel .grab').first();
  await expect(grab).toBeVisible({ timeout: 15_000 });
  const box = await grab.boundingBox();
  expect(box, 'sheet grab handle bbox').toBeTruthy();
  const midX = box.x + box.width / 2;
  const startY = box.y + Math.min(8, box.height / 2);
  const endY = Math.max(48, startY - Math.round((page.viewportSize()?.height || 844) * 0.42));
  await page.mouse.move(midX, startY);
  await page.mouse.down();
  await page.mouse.move(midX, endY, { steps: 18 });
  await page.mouse.up();
  await page.waitForFunction(() => {
    const s = document.getElementById('panel')?.dataset?.sheetSnap;
    return s === 'half' || s === 'full';
  }, null, { timeout: 10_000 });
}

async function clickTab(page, tab) {
  await raiseSheetIfNeeded(page);
  const btn = page.locator(`[data-m88-tab="${tab}"]`).first();
  await btn.scrollIntoViewIfNeeded().catch(() => {});
  await expect(btn).toBeVisible({ timeout: 30_000 });
  await btn.click();
  await page.waitForFunction((t) => {
    const panel = document.querySelector(`[data-analysis-view="${t}"]`);
    return !!(panel && !panel.hidden && getComputedStyle(panel).display !== 'none');
  }, tab, { timeout: 30_000 });
}

async function searchOpen(page, q) {
  // Coordinates resolve client-side (no geocoder); place names use /api/search.
  await page.locator('#q').fill(q);
  await page.waitForSelector('#results.show .res', { timeout: 60_000 });
  await page.locator('#results.show .res').first().click();
  await page.locator('#panel.open .m88-shell, #panel.open .m88-peek').first()
    .waitFor({ state: 'attached', timeout: 120_000 });
}

/** Pin A / Penuganchiprolu — coordinates preferred for local vite preview reliability. */
const SEARCH_Q = '16.88711, 80.24327';

async function dismissWelcomeExplore(page) {
  await page.locator('#btn-explore-map').click();
  await expect(page.locator('#welcome')).toBeHidden({ timeout: 15_000 });
}

async function openAnalyseViaSearch(page, q = 'Penuganchiprolu') {
  await searchOpen(page, q);
}

/**
 * Fly to a real plant from raw GeoJSON (Madhira corridor), return screen point.
 * Prefers unclustered ov-plants; falls back to raw project even if query is empty.
 */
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
    // z≥12.5 so unclustered plant glyphs are drawn (Explore gate hides them below 11).
    map.easeTo({ center: [lon, lat], zoom: 13.2, duration: 0, padding: { top: 48, bottom: 120, left: 24, right: 24 } });
    map.resize?.();
    try {
      const vis = window.__atlas?.visible;
      if (vis) vis.plants = true;
      for (const id of ['ov-plants', 'ov-plants-cluster', 'ov-plants-count', 'ov-plants-casing', 'ov-plants-outline']) {
        if (map.getLayer?.(id)) map.setLayoutProperty(id, 'visibility', 'visible');
      }
    } catch { /* */ }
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

/** Fire MapLibre click at lng/lat (more reliable than mouse when sheet chrome steals hits). */
async function mapClickAtLngLat(page, lon, lat) {
  await page.evaluate(({ lon: x, lat: y }) => {
    const map = window.__atlas?.map;
    if (!map) throw new Error('map missing');
    const point = map.project([x, y]);
    map.fire('click', {
      lngLat: { lng: x, lat: y },
      point,
      originalEvent: { preventDefault() {}, stopPropagation() {} },
    });
  }, { lon, lat });
}

/**
 * Open a plant feature card then Analyse.
 * &lt;640 (phone/phone-sm): tap plant marker on the map — no explore rail.
 * ≥640: click plant in explore-rail list (opens feature card).
 */
async function openPlantAnalyse(page, { which = 0 } = {}) {
  const w = page.viewportSize()?.width || 1440;
  await page.evaluate(() => document.body.classList.add('exploring'));

  if (w >= 640) {
    await page.evaluate(() => {
      document.body.classList.add('exploring');
      document.dispatchEvent(new CustomEvent('explore-started'));
      window.__atlas?.map?.easeTo?.({ center: [80.3, 16.9], zoom: 11.2, duration: 0 });
    });
    await page.waitForTimeout(900);
    const plant = page.locator('#explore-rail .explore-plant').nth(which);
    const railReady = await plant.isVisible().catch(() => false)
      || await plant.waitFor({ state: 'visible', timeout: 20_000 }).then(() => true).catch(() => false);
    if (railReady) {
      await plant.click();
      // Feature-card Analyse only (ignore hidden "Analyse pin again" menu items).
      const analyse = page.locator('#panel.open button.wide[data-act="analyse"], #panel.open button.act[data-act="analyse"]').first();
      await expect(analyse).toBeVisible({ timeout: 30_000 });
      await analyse.click();
      return;
    }
    // Tablet / sparse view: fall through to map-marker tap (same as phone).
  }

  // Hide explore rail + temporarily disarm sheet/panel so the map (not chrome) gets the tap.
  await page.evaluate(() => {
    const rail = document.getElementById('explore-rail');
    if (rail) rail.hidden = true;
    const float = document.getElementById('site-float');
    if (float) float.style.visibility = 'hidden';
    const panel = document.getElementById('panel');
    if (panel) {
      panel.style.pointerEvents = 'none';
      // Keep peeking sheet from swallowing plant taps on phone.
      if (panel.classList.contains('sheet') || window.innerWidth < 640) {
        panel.dataset.sheetSnap = 'peek';
      }
    }
    // Plants must be on for map glyph hits (Explore zoom gate ≥11).
    try {
      const map = window.__atlas?.map;
      const vis = window.__atlas?.visible;
      if (vis) vis.plants = true;
      for (const id of ['ov-plants', 'ov-plants-cluster', 'ov-plants-count', 'ov-plants-casing', 'ov-plants-outline']) {
        if (map?.getLayer?.(id)) map.setLayoutProperty(id, 'visibility', 'visible');
      }
    } catch { /* */ }
  });

  for (let attempt = 0; attempt < 8; attempt++) {
    // Dismiss accidental site / leave dialog from a prior miss (empty-map → showPoint).
    const leaveCancel = page.locator('[data-leave="cancel"]').first();
    if (await leaveCancel.isVisible().catch(() => false)) await leaveCancel.click().catch(() => {});
    const analysing = await page.locator('#panel.open [data-feature="decision-gauge-evidence"], #panel.open .m88-hero').first().isVisible().catch(() => false);
    if (analysing) {
      await page.locator('#panel-close, button[aria-label="Close analysis"]').first().click().catch(() => {});
      const leaveAnalyse = page.locator('[data-leave="analyse"]').first();
      if (await leaveAnalyse.isVisible().catch(() => false)) await leaveAnalyse.click().catch(() => {});
      else if (await leaveCancel.isVisible().catch(() => false)) await leaveCancel.click().catch(() => {});
      await page.waitForTimeout(400);
    }

    const pt = await flyToPlantMarker(page, which + (attempt > 2 ? attempt - 2 : 0));
    expect(pt, `plant marker on map (attempt ${attempt})`).toBeTruthy();
    await page.waitForTimeout(700);
    // MapLibre click at plant lng/lat (sheet chrome often steals mouse.click).
    await mapClickAtLngLat(page, pt.lon, pt.lat);
    await page.waitForTimeout(800);
    // Re-enable panel for the feature-card Analyse button.
    await page.evaluate(() => {
      const panel = document.getElementById('panel');
      if (panel) panel.style.pointerEvents = '';
    });
    const analyse = page.locator('#panel.open button.wide[data-act="analyse"], #panel.open button.act[data-act="analyse"]').first();
    if (await analyse.isVisible().catch(() => false)) {
      await analyse.click();
      return;
    }
    // Missed — disarm panel again for the next map tap.
    await page.evaluate(() => {
      const panel = document.getElementById('panel');
      if (panel) panel.style.pointerEvents = 'none';
    });
  }
  throw new Error('plant feature card Analyse not found after map taps');
}

const PATHS = [
  {
    id: 'a',
    name: 'a Just explore',
    run: async (page) => {
      await gotoAtlas(page);
      await page.locator('#btn-explore-map').click();
      await assertSiteState(page, { exploreOnly: true });
      if ((page.viewportSize()?.width || 0) >= 640) {
        await expect(page.locator('#explore-rail:not([hidden])')).toBeVisible({ timeout: 20_000 });
      }
    },
  },
  {
    id: 'b',
    name: 'b Find a location (start search)',
    run: async (page) => {
      await gotoAtlas(page);
      await page.locator('#btn-start-search').click();
      await expect(page.locator('#q')).toBeVisible({ timeout: 15_000 });
      await expect(page.locator('#q')).toBeFocused();
      await assertSiteState(page, { exploreOnly: true, allowWelcome: true });
    },
  },
  {
    id: 'c',
    name: 'c Search → result → Analyse panel',
    run: async (page) => {
      await gotoAtlas(page);
      await openAnalyseViaSearch(page, SEARCH_Q);
      await assertSiteState(page, { expectEvidence: true });
    },
  },
  {
    id: 'd',
    name: 'd Feature card Analyse (plant list / inspect)',
    run: async (page) => {
      await gotoAtlas(page);
      await dismissWelcomeExplore(page);
      await openPlantAnalyse(page, { which: 0 });
      await assertSiteState(page);
    },
  },
  {
    id: 'e',
    name: 'e Tools “Analyse this spot”',
    run: async (page) => {
      await gotoAtlas(page);
      await dismissWelcomeExplore(page);
      await page.evaluate(() => {
        const rail = document.getElementById('explore-rail');
        if (rail) rail.hidden = true;
      });
      const canvas = page.locator('canvas.maplibregl-canvas').first();
      await expect(canvas).toBeVisible({ timeout: 30_000 });
      const box = await canvas.boundingBox();
      expect(box, 'map canvas bbox').toBeTruthy();
      const x = box.x + box.width * 0.55;
      const y = box.y + box.height * 0.4;
      await page.mouse.click(x, y, { button: 'right' });
      const spot = page.locator('#ctx.show [data-c="analyse"], #ctx [data-c="analyse"]').first();
      if (!(await spot.isVisible().catch(() => false))) {
        // Phone / touch: MapLibre long-press path — fire contextmenu at map point.
        await page.evaluate(({ px, py }) => {
          const map = window.__atlas?.map;
          if (!map) return;
          const rect = map.getCanvas().getBoundingClientRect();
          const point = { x: px - rect.left, y: py - rect.top };
          const ll = map.unproject([point.x, point.y]);
          map.fire('contextmenu', {
            lngLat: ll,
            point,
            originalEvent: { preventDefault() {} },
            preventDefault() {},
          });
        }, { px: x, py: y });
      }
      await expect(spot).toBeVisible({ timeout: 15_000 });
      await spot.click();
      await assertSiteState(page);
    },
  },
  {
    id: 'f',
    name: 'f Inspect “Analyse here instead”',
    run: async (page) => {
      await gotoAtlas(page);
      await openAnalyseViaSearch(page, SEARCH_Q);
      await assertSiteState(page, { expectEvidence: true });
      // Minimize so the left panel does not intercept the station tap.
      await page.locator('#panel-minimize').click();
      await expect(page.locator('#panel.minimized')).toBeVisible({ timeout: 10_000 });
      await page.evaluate(() => window.__atlas?.map?.resize?.());
      await page.waitForTimeout(500);
      // Phone sheet + site-float intercept map taps — hide chrome for the station hit.
      await page.evaluate(() => {
        const float = document.getElementById('site-float');
        if (float) float.style.visibility = 'hidden';
        const panel = document.getElementById('panel');
        if (panel) panel.style.pointerEvents = 'none';
      });
      const canvas = page.locator('canvas.maplibregl-canvas').first();
      const inspectAnalyse = page.locator('#inspect-card.open [data-inspect-analyse]').first();
      let opened = false;
      for (let attempt = 0; attempt < 10; attempt++) {
        const pt = await page.evaluate((idx) => {
          const map = window.__atlas?.map;
          if (!map) return null;
          const layerIds = ['ov-site-stations', 'ov-site-stations-label']
            .filter((id) => map.getLayer?.(id));
          const feats = (layerIds.length
            ? (map.queryRenderedFeatures?.({ layers: layerIds }) || [])
            : [])
            .filter((f) => f.geometry?.type === 'Point');
          const seen = new Set();
          const unique = [];
          for (const f of feats) {
            const key = String(f.properties?.label ?? f.properties?.id ?? '');
            if (seen.has(key)) continue;
            seen.add(key);
            unique.push(f);
          }
          if (!unique.length) return null;
          const rect = map.getCanvas().getBoundingClientRect();
          const f = unique[Math.min(idx, unique.length - 1)];
          const p = map.project(f.geometry.coordinates);
          if (p.x < 8 || p.y < 8 || p.x > rect.width - 8 || p.y > rect.height - 8) return null;
          return { canvasX: p.x, canvasY: p.y, label: String(f.properties?.label || '') };
        }, attempt);
        if (!pt) continue;
        await canvas.click({ position: { x: pt.canvasX, y: pt.canvasY } });
        await page.waitForTimeout(500);
        if (await inspectAnalyse.isVisible().catch(() => false)) {
          opened = true;
          break;
        }
      }
      await page.evaluate(() => {
        const float = document.getElementById('site-float');
        if (float) float.style.visibility = '';
        const panel = document.getElementById('panel');
        if (panel) panel.style.pointerEvents = '';
      });
      expect(opened, 'Inspect “Analyse here instead” after station tap').toBe(true);
      await inspectAnalyse.click();
      await assertSiteState(page);
    },
  },
  {
    id: 'g',
    name: 'g Saved site',
    run: async (page) => {
      // Saved-site via addInitScript — do not click through UI Save.
      await seedSavedSites(page, [SITE_A]);
      await clearUiPrefs(page);
      await page.goto(PREVIEW || '/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
      await waitAtlas(page);
      await dismissWelcomeExplore(page);
      // Zoom in so the sites pin wins over the trunk line under Penuganchiprolu.
      await page.evaluate((s) => {
        const map = window.__atlas?.map;
        if (!map) throw new Error('map missing');
        try {
          const vis = window.__atlas?.visible;
          if (vis) vis.sites = true;
          for (const id of ['ov-sites', 'ov-sites-label', 'ov-sites-pin']) {
            if (map.getLayer?.(id)) map.setLayoutProperty(id, 'visibility', 'visible');
          }
        } catch { /* */ }
        map.easeTo({ center: [s.lon, s.lat], zoom: 14, duration: 0, padding: { top: 40, bottom: 120, left: 24, right: 24 } });
        map.resize?.();
      }, SITE_A);
      await page.waitForTimeout(900);
      await mapClickAtLngLat(page, SITE_A.lon, SITE_A.lat);
      await page.waitForTimeout(600);
      // If trunk/feature card won the hit, run Analyse from that card (same pin).
      const analyse = page.locator('#panel.open button.wide[data-act="analyse"], #panel.open button.act[data-act="analyse"]').first();
      const shell = page.locator('#panel.open .m88-shell, #panel.open .m88-peek').first();
      if (!(await shell.isVisible().catch(() => false)) && await analyse.isVisible().catch(() => false)) {
        await analyse.click();
      }
      await assertSiteState(page);
    },
  },
  {
    id: 'h',
    name: 'h Layers panel Napier land checkbox',
    run: async (page) => {
      await gotoAtlas(page);
      await openAnalyseViaSearch(page, SEARCH_Q);
      await clickTab(page, 'supply');
      // #btn-layers lives inside the Map layers <details> menu.
      const layersMenu = page.locator('#quick-layers');
      if (!(await layersMenu.evaluate((el) => el.open).catch(() => false))) {
        await page.locator('#quick-layers > summary').click();
      }
      await page.locator('#btn-layers').click();
      const layers = page.locator('#layers.open').first();
      await expect(layers).toBeVisible({ timeout: 15_000 });
      // .sw input is display:none — click the label (custom switch).
      const napierLabel = page.locator('#layers.open label.sw:has(input[data-vis="_napierLand"])').first();
      await napierLabel.scrollIntoViewIfNeeded();
      await expect(napierLabel).toBeVisible({ timeout: 15_000 });
      await napierLabel.click();
      await page.waitForTimeout(600);
      const on = await page.evaluate(() => !!window.__atlas?.visible?._napierLand);
      expect(on).toBe(true);
      await page.locator('#layers-close').click();
      await expect(page.locator('#layers.open')).toHaveCount(0);
      // Hex cells need z≥12; phone sheet often leaves the camera under that.
      await page.evaluate(() => {
        const map = window.__atlas?.map;
        if (!map) return;
        if (map.getZoom() < 12.2) map.easeTo({ zoom: 12.5, duration: 0 });
        map.resize?.();
      });
      await page.waitForTimeout(1200);
      await assertSiteState(page, { expectNapierOn: true });
    },
  },
  {
    id: 'i',
    name: 'i Minimise / restore panel',
    run: async (page) => {
      await gotoAtlas(page);
      await openAnalyseViaSearch(page, SEARCH_Q);
      await page.locator('#panel-minimize').click();
      await expect(page.locator('#panel.minimized')).toBeVisible({ timeout: 10_000 });
      // Restore is the dedicated float chip (clicking #site-float alone is a no-op).
      const restore = page.locator('#site-float [data-float-restore]').first();
      await expect(restore).toBeVisible({ timeout: 10_000 });
      await restore.click();
      await expect(page.locator('#panel.open:not(.minimized)')).toBeVisible({ timeout: 10_000 });
      await assertSiteState(page);
    },
  },
  {
    id: 'j',
    name: 'j Expand / collapse panel (desktop)',
    run: async (page) => {
      await gotoAtlas(page);
      await openAnalyseViaSearch(page, SEARCH_Q);
      await page.locator('#panel-expand').click();
      await expect(page.locator('#panel.expanded')).toBeVisible({ timeout: 10_000 });
      await page.locator('#panel-expand').click();
      await expect(page.locator('#panel.open:not(.expanded)')).toBeVisible({ timeout: 10_000 });
      await assertSiteState(page);
    },
  },
  {
    id: 'k',
    name: 'k Leave analysis / close panel',
    run: async (page) => {
      await gotoAtlas(page);
      await openAnalyseViaSearch(page, SEARCH_Q);
      await assertSiteState(page);
      await page.locator('#panel-close').click();
      await assertSiteState(page, { expectClosed: true });
    },
  },
  {
    id: 'l',
    name: 'l Compare tab',
    run: async (page) => {
      await seedSavedSites(page, [SITE_A, SITE_B]);
      await clearUiPrefs(page);
      await page.goto(PREVIEW || '/', { waitUntil: 'domcontentloaded', timeout: 120_000 });
      await waitAtlas(page);
      await openAnalyseViaSearch(page, SEARCH_Q);
      await clickTab(page, 'compare');
      await expect(page.locator('[data-analysis-view="compare"]')).toBeVisible({ timeout: 30_000 });
      await assertSiteState(page);
    },
  },
  {
    id: 'm',
    name: 'm Tab Decision → Supply (Napier toggle host)',
    run: async (page) => {
      await gotoAtlas(page);
      await openAnalyseViaSearch(page, SEARCH_Q);
      await clickTab(page, 'decision');
      await clickTab(page, 'supply');
      await expect(
        page.locator('[data-feature="supply-napier-toggle"], [data-m88-action="toggle-napier-land"]').first(),
      ).toBeVisible({ timeout: 15_000 });
      await assertSiteState(page);
    },
  },
];

const PATH_D2 = {
  id: 'd2',
  name: 'd2 Napier ON then feature-card to site 2 → hex 0',
  run: async (page) => {
    await gotoAtlas(page);
    await openAnalyseViaSearch(page, SEARCH_Q);
    await clickTab(page, 'supply');
    await page.locator('[data-m88-action="toggle-napier-land"]').first().click();
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => !!window.__atlas?.visible?._napierLand)).toBe(true);
    await page.locator('#panel-close').click();
    await expect(page.locator('#panel.open')).toHaveCount(0);
    await openPlantAnalyse(page, { which: 1 });
    await assertSiteState(page);
    expect(await page.evaluate(() => !!window.__atlas?.visible?._napierLand)).toBe(false);
  },
};

test.describe('UI 9.4-S1.2 entry paths a–m × viewports', () => {
  // Local vite preview: omit PREVIEW_URL (playwright webServer). Deployed: set PREVIEW_URL.
  for (const vp of VIEWPORTS) {
    for (const path of PATHS) {
      const skipReason = SKIP[path.id]?.[vp.name];
      test(`${vp.name}: ${path.name}`, async ({ page }) => {
        test.setTimeout(300_000);
        if (skipReason) test.skip(true, skipReason);
        const pageErrors = attachPageErrors(page);
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await path.run(page);
        expect(pageErrors, `pageerror end of path: ${pageErrors.join(' | ')}`).toEqual([]);
        await assertNoHorizontalOverflow(page);
      });
    }

    test(`${vp.name}: ${PATH_D2.name}`, async ({ page }) => {
      test.setTimeout(300_000);
      const skipReason = SKIP.d2?.[vp.name];
      if (skipReason) test.skip(true, skipReason);
      const pageErrors = attachPageErrors(page);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await PATH_D2.run(page);
      expect(pageErrors, `pageerror end of d2: ${pageErrors.join(' | ')}`).toEqual([]);
      await assertNoHorizontalOverflow(page);
    });
  }
});
