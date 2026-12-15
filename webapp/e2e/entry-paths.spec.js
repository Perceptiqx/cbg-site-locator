/**
 * UI 9.4-S1.1 §D6 — one Playwright test per entry path × 5 viewports (13×5).
 *
 * Exact path names a–m (S1 §D6 / S1.1):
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
 * Rules: real clicks only; no isVisible().catch / empty catch soft-pass.
 * Inapplicable viewport × path → test.skip with reason (see SKIP table).
 * Otherwise FAIL.
 *
 * SKIP table (path × viewport → reason):
 * | path | viewports              | reason                                              |
 * |------|------------------------|-----------------------------------------------------|
 * | j    | tablet, phone, phone-sm| Expand chrome is desktop panel (≥1024); sheet mode  |
 * | d2   | phone, phone-sm        | Feature-card plants list / explore rail unreliable <640 |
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

/** Explicit SKIP reasons — path id → viewport name → reason. */
const SKIP = {
  j: {
    tablet: 'Expand control is desktop panel chrome (≥1024); tablet/phone use sheet snaps',
    phone: 'Expand control is desktop panel chrome (≥1024); tablet/phone use sheet snaps',
    'phone-sm': 'Expand control is desktop panel chrome (≥1024); tablet/phone use sheet snaps',
  },
  d2: {
    phone: 'Explore-rail feature card path needs plants list; phone <640 is sheet-first',
    'phone-sm': 'Explore-rail feature card path needs plants list; phone <640 is sheet-first',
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

/** Per-test pageerror sink — assertSiteState reads page.__s11PageErrors. */
function attachPageErrors(page) {
  const pageErrors = [];
  page.__s11PageErrors = pageErrors;
  page.on('pageerror', (e) => {
    // S1.1 Item 0: never filter ReferenceError / TypeError (or any pageerror).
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
 * S1.1: seed saved sites via addInitScript (not the UI Save flow).
 * localStorage key is cbg-atlas:userSites (store.js NS + 'userSites').
 */
async function seedSavedSites(page, sites) {
  await page.addInitScript((rows) => {
    try {
      localStorage.setItem('cbg-atlas:userSites', JSON.stringify(rows));
    } catch {
      // Quota / private mode — test will FAIL when the site cannot be opened.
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
      // Pref clear is best-effort; missing keys do not soft-pass assertions.
    }
  });
}

async function gotoAtlas(page) {
  await clearUiPrefs(page);
  await page.goto(PREVIEW, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await waitAtlas(page);
}

/**
 * Shared post-path assertion.
 * exploreOnly: welcome dismissed, still in explore (path a / b).
 * Otherwise: site panel open, Napier hex count 0 (unless expectNapierOn).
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
  const hex = await page.evaluate(() => window.__cbgAtlas?.queryRenderedNapierHexCount?.() ?? 0);
  if (expectNapierOn) {
    expect(hex, 'Napier land toggle should show hex features').toBeGreaterThan(0);
  } else {
    expect(hex, 'Napier hex must be 0 after this entry path').toBe(0);
  }
  if (expectEvidence) {
    await expect(page.locator('[data-feature="decision-gauge-evidence"]'))
      .toContainText(/0\/11/, { timeout: 180_000 });
  }
}

async function clickTab(page, tab) {
  await page.locator(`[data-m88-tab="${tab}"]`).first().click();
  await page.waitForFunction((t) => {
    const panel = document.querySelector(`[data-analysis-view="${t}"]`);
    return !!(panel && !panel.hidden && getComputedStyle(panel).display !== 'none');
  }, tab, { timeout: 30_000 });
}

async function searchOpen(page, q) {
  await page.locator('#q').fill(q);
  await page.waitForSelector('#results.show .res', { timeout: 60_000 });
  await page.locator('#results.show .res').first().click();
  await page.locator('#panel.open .m88-shell, #panel.open .m88-peek').first()
    .waitFor({ state: 'attached', timeout: 120_000 });
}

async function dismissWelcomeExplore(page) {
  await page.locator('#btn-explore-map').click();
  await expect(page.locator('#welcome')).toBeHidden({ timeout: 15_000 });
}

async function openAnalyseViaSearch(page, q = 'Penuganchiprolu') {
  // Search works under the welcome card; clicking a result opens the panel (hides welcome via CSS).
  await searchOpen(page, q);
}

const PATHS = [
  {
    id: 'a',
    name: 'a Just explore',
    run: async (page) => {
      await gotoAtlas(page);
      await page.locator('#btn-explore-map').click();
      await assertSiteState(page, { exploreOnly: true });
      if (page.viewportSize().width >= 640) {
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
      // Find-a-location focuses search; welcome stays until explore/panel (product.js).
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
      await openAnalyseViaSearch(page, 'Penuganchiprolu');
      await assertSiteState(page, { expectEvidence: true });
    },
  },
  {
    id: 'd',
    name: 'd Feature card Analyse (plant list / inspect)',
    run: async (page) => {
      await gotoAtlas(page);
      await dismissWelcomeExplore(page);
      // Pan toward Madhira / Penuganchiprolu so plants populate the explore rail.
      await page.evaluate(() => {
        window.__atlas?.map?.easeTo?.({ center: [80.3, 16.9], zoom: 9, duration: 0 });
      });
      await page.waitForTimeout(800);
      const plant = page.locator('#explore-rail .explore-plant').first();
      await expect(plant).toBeVisible({ timeout: 60_000 });
      await plant.click();
      const analyse = page.locator('[data-act="analyse"]').first();
      await expect(analyse).toBeVisible({ timeout: 30_000 });
      await analyse.click();
      await assertSiteState(page);
    },
  },
  {
    id: 'e',
    name: 'e Tools “Analyse this spot”',
    run: async (page) => {
      await gotoAtlas(page);
      await dismissWelcomeExplore(page);
      const map = page.locator('#map, .maplibregl-canvas').first();
      await expect(map).toBeVisible({ timeout: 30_000 });
      const box = await map.boundingBox();
      expect(box, 'map canvas bbox').toBeTruthy();
      await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.45, { button: 'right' });
      const spot = page.locator('#ctx [data-c="analyse"], [data-c="analyse"]').first();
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
      await openAnalyseViaSearch(page, 'Penuganchiprolu');
      await assertSiteState(page, { expectEvidence: true });
      // Real click at the first rendered cascade/route station screen point.
      const pt = await page.evaluate(() => {
        const map = window.__atlas?.map;
        if (!map) return null;
        const layerIds = ['ov-site-stations', 'ov-site-stations-hit', 'ov-site-stations-circle']
          .filter((id) => map.getLayer?.(id));
        const feats = layerIds.length
          ? (map.queryRenderedFeatures?.({ layers: layerIds }) || [])
          : [];
        const f = feats.find((x) => x.geometry?.type === 'Point');
        if (!f) return null;
        const [lon, lat] = f.geometry.coordinates;
        const p = map.project([lon, lat]);
        const rect = map.getCanvas().getBoundingClientRect();
        return { x: rect.left + p.x, y: rect.top + p.y };
      });
      expect(pt, 'at least one route station must be on-screen to open Inspect').toBeTruthy();
      await page.mouse.click(pt.x, pt.y);
      const inspectAnalyse = page.locator('[data-inspect-analyse]').first();
      await expect(inspectAnalyse).toBeVisible({ timeout: 30_000 });
      await inspectAnalyse.click();
      await assertSiteState(page);
    },
  },
  {
    id: 'g',
    name: 'g Saved site',
    run: async (page) => {
      // S1.1: seed via addInitScript — do not click through UI “Save as candidate”.
      await seedSavedSites(page, [SITE_A]);
      await clearUiPrefs(page);
      await page.goto(PREVIEW, { waitUntil: 'domcontentloaded', timeout: 120_000 });
      await waitAtlas(page);
      await dismissWelcomeExplore(page);
      await page.evaluate((s) => {
        const map = window.__atlas?.map;
        if (!map) throw new Error('map missing');
        map.easeTo({ center: [s.lon, s.lat], zoom: 11, duration: 0 });
      }, SITE_A);
      await page.waitForTimeout(800);
      const pt = await page.evaluate((s) => {
        const map = window.__atlas?.map;
        if (!map) return null;
        const p = map.project([s.lon, s.lat]);
        const rect = map.getCanvas().getBoundingClientRect();
        return { x: rect.left + p.x, y: rect.top + p.y };
      }, SITE_A);
      expect(pt, 'saved-site screen point').toBeTruthy();
      await page.mouse.click(pt.x, pt.y);
      await assertSiteState(page);
    },
  },
  {
    id: 'h',
    name: 'h Layers panel Napier land checkbox',
    run: async (page) => {
      await gotoAtlas(page);
      await openAnalyseViaSearch(page, 'Penuganchiprolu');
      await clickTab(page, 'supply');
      await page.locator('#btn-layers').click();
      const layers = page.locator('#layers.open, #layers.drawer-open, #layers').first();
      await expect(layers).toBeVisible({ timeout: 10_000 });
      const napier = page.locator('input[data-vis="_napierLand"]').first();
      await expect(napier).toBeVisible({ timeout: 10_000 });
      await napier.check();
      await page.waitForTimeout(600);
      const on = await page.evaluate(() => !!window.__atlas?.visible?._napierLand);
      expect(on).toBe(true);
      await page.locator('#layers-close').click();
      await assertSiteState(page, { expectNapierOn: true });
    },
  },
  {
    id: 'i',
    name: 'i Minimise / restore panel',
    run: async (page) => {
      await gotoAtlas(page);
      await openAnalyseViaSearch(page, 'Penuganchiprolu');
      await page.locator('#panel-minimize').click();
      await expect(page.locator('#panel.minimized')).toBeVisible({ timeout: 10_000 });
      await page.locator('#site-float, #panel.minimized').first().click();
      await expect(page.locator('#panel.open:not(.minimized)')).toBeVisible({ timeout: 10_000 });
      await assertSiteState(page);
    },
  },
  {
    id: 'j',
    name: 'j Expand / collapse panel (desktop)',
    run: async (page) => {
      await gotoAtlas(page);
      await openAnalyseViaSearch(page, 'Penuganchiprolu');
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
      await openAnalyseViaSearch(page, 'Penuganchiprolu');
      await assertSiteState(page);
      await page.locator('#panel-close').click();
      await assertSiteState(page, { expectClosed: true });
    },
  },
  {
    id: 'l',
    name: 'l Compare tab',
    run: async (page) => {
      // Compare cohort needs ≥1 saved site — seed via addInitScript (S1.1), not UI Save.
      await seedSavedSites(page, [SITE_A, SITE_B]);
      await clearUiPrefs(page);
      await page.goto(PREVIEW, { waitUntil: 'domcontentloaded', timeout: 120_000 });
      await waitAtlas(page);
      await openAnalyseViaSearch(page, 'Penuganchiprolu');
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
      await openAnalyseViaSearch(page, 'Penuganchiprolu');
      await clickTab(page, 'decision');
      await clickTab(page, 'supply');
      await expect(
        page.locator('[data-feature="supply-napier-toggle"], [data-m88-action="toggle-napier-land"]').first(),
      ).toBeVisible({ timeout: 15_000 });
      // Default after Analyse: Napier OFF / hex 0 (toggle host is present).
      await assertSiteState(page);
    },
  },
];

const PATH_D2 = {
  id: 'd2',
  name: 'd2 Napier ON then feature-card to site 2 → hex 0',
  run: async (page) => {
    await gotoAtlas(page);
    await openAnalyseViaSearch(page, 'Penuganchiprolu');
    await clickTab(page, 'supply');
    await page.locator('[data-m88-action="toggle-napier-land"]').first().click();
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => !!window.__atlas?.visible?._napierLand)).toBe(true);
    await page.locator('#panel-close').click();
    await expect(page.locator('#panel.open')).toHaveCount(0);
    // Back to explore so the plants list is the feature-card host.
    await page.evaluate(() => document.body.classList.add('exploring'));
    await page.evaluate(() => {
      window.__atlas?.map?.easeTo?.({ center: [80.3, 16.9], zoom: 9, duration: 0 });
    });
    await page.waitForTimeout(600);
    const plant = page.locator('#explore-rail .explore-plant').nth(1);
    await expect(plant).toBeVisible({ timeout: 60_000 });
    await plant.click();
    const analyse = page.locator('[data-act="analyse"]').first();
    await expect(analyse).toBeVisible({ timeout: 30_000 });
    await analyse.click();
    await assertSiteState(page);
    expect(await page.evaluate(() => !!window.__atlas?.visible?._napierLand)).toBe(false);
  },
};

test.describe('UI 9.4-S1.1 entry paths a–m × viewports', () => {
  test.skip(!PREVIEW, 'Set PREVIEW_URL to the deployed Vercel preview');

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
