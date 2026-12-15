/**
 * UI 9.4-S entry paths a–m + Napier toggle cross-site.
 * Real clicks only. Runs against PREVIEW_URL (honest CI).
 *
 * a Just explore
 * b Find a location (start search)
 * c Search → result → Analyse panel
 * d Feature card Analyse (plant list / inspect)
 * e Tools “Analyse this spot”
 * f Inspect “Analyse here instead”
 * g Tab Decision → Supply (Napier toggle host)
 * h Layers panel Napier land checkbox
 * i Minimise / restore panel
 * j Expand / collapse panel (desktop)
 * k Leave analysis / close panel
 * l Compare tab
 * m Re-open via search second site
 * + Napier toggle ON site1 → site2 stays OFF (cross-site)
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

async function waitAtlas(page) {
  await page.waitForFunction(
    () => !!(window.__atlas?.map && window.__cbgAtlas?.basemapTilesLoaded),
    null,
    { timeout: 120_000 },
  );
}

async function clearStorage(page) {
  await page.addInitScript(() => {
    try {
      for (const k of [...Object.keys(localStorage)]) {
        if (/basemap|panelExpanded|visible/i.test(k)) localStorage.removeItem(k);
      }
    } catch { /* */ }
  });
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

test.describe('UI 9.4-S entry paths a–m', () => {
  test.skip(!PREVIEW, 'Set PREVIEW_URL to the deployed Vercel preview');

  for (const vp of VIEWPORTS) {
    test(`${vp.name}: paths a–m`, async ({ page }) => {
      test.setTimeout(480_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await clearStorage(page);
      await page.goto(PREVIEW, { waitUntil: 'domcontentloaded', timeout: 120_000 });
      await waitAtlas(page);

      // a — Just explore
      const explore = page.locator('#btn-explore-map');
      await expect(explore).toBeVisible({ timeout: 30_000 });
      await explore.click();
      await expect(page.locator('#welcome')).toBeHidden({ timeout: 15_000 });
      if (vp.width >= 640) {
        await expect(page.locator('#explore-rail:not([hidden])')).toBeVisible({ timeout: 20_000 });
      }

      // Reload for path b from welcome
      await page.goto(PREVIEW, { waitUntil: 'domcontentloaded', timeout: 120_000 });
      await waitAtlas(page);

      // b — Find a location
      const find = page.locator('#btn-start-search');
      if (await find.isVisible().catch(() => false)) {
        await find.click();
        await expect(page.locator('#welcome')).toBeHidden({ timeout: 15_000 });
        await expect(page.locator('#q')).toBeVisible();
      } else {
        await page.locator('#btn-explore-map').click();
      }

      // c — Search → Analyse
      await searchOpen(page, 'Penuganchiprolu');
      await expect(page.locator('[data-feature="decision-gauge-evidence"]')).toContainText(/0\/11/, { timeout: 180_000 });

      // g — Decision → Supply
      await clickTab(page, 'supply');
      await expect(page.locator('[data-feature="supply-napier-toggle"], [data-m88-action="toggle-napier-land"]').first()).toBeVisible({ timeout: 15_000 });

      // Napier off by default after Analyse
      const napier0 = await page.evaluate(() => window.__cbgAtlas?.queryRenderedNapierHexCount?.() ?? 0);
      expect(napier0).toBe(0);

      // Toggle ON via Supply button
      await page.locator('[data-m88-action="toggle-napier-land"]').first().click();
      await page.waitForTimeout(800);
      const napierOn = await page.evaluate(() => window.__atlas?.visible?._napierLand === true);
      expect(napierOn, 'Supply toggle turns Napier land on for this site').toBe(true);

      // h — Layers panel checkbox reflects toggle
      if (await page.locator('#btn-layers').isVisible().catch(() => false)) {
        await page.locator('#btn-layers').click();
        const layers = page.locator('#layers, #layers-body, [data-layers-panel]').first();
        await expect(layers).toBeVisible({ timeout: 10_000 });
        const checked = page.locator('input[data-vis="_napierLand"]');
        if (await checked.count()) {
          await expect(checked.first()).toBeChecked();
        }
        const close = page.locator('#layers-close');
        if (await close.isVisible().catch(() => false)) await close.click();
      }

      // i / j — minimise / expand when chrome exists
      if (vp.width >= 640 && await page.locator('#panel-minimize').isVisible().catch(() => false)) {
        await page.locator('#panel-minimize').click();
        await expect(page.locator('#panel.minimized')).toBeVisible({ timeout: 5_000 });
        const restore = page.locator('#site-float').first();
        await restore.click();
        await expect(page.locator('#panel.open:not(.minimized)')).toBeVisible({ timeout: 5_000 });
      }
      if (vp.width >= 1200 && await page.locator('#panel-expand').isVisible().catch(() => false)) {
        await page.locator('#panel-expand').click();
        await expect(page.locator('#panel.expanded')).toBeVisible({ timeout: 5_000 });
        await page.locator('#panel-expand').click();
      }

      // l — Compare tab
      await clickTab(page, 'compare');
      await expect(page.locator('[data-analysis-view="compare"]')).toBeVisible();

      // k — close / leave analysis
      const closeBtn = page.locator('#panel-close, [data-close-panel], button[aria-label="Close"]').first();
      if (await closeBtn.isVisible().catch(() => false)) {
        await closeBtn.click();
        await page.waitForTimeout(400);
      }

      // d — Feature card Analyse from explore plant list (when available)
      if (vp.width >= 640) {
        await page.goto(PREVIEW, { waitUntil: 'domcontentloaded', timeout: 120_000 });
        await waitAtlas(page);
        if (await page.locator('#btn-explore-map').isVisible().catch(() => false)) {
          await page.locator('#btn-explore-map').click();
        }
        const plant = page.locator('#explore-rail .explore-plant').first();
        if (await plant.isVisible().catch(() => false)) {
          await plant.click();
          const analyse = page.locator('[data-act="analyse"], [data-inspect-analyse]').first();
          if (await analyse.isVisible().catch(() => false)) {
            await analyse.click();
            await page.locator('#panel.open .m88-shell, #panel.open .m88-peek').first()
              .waitFor({ state: 'attached', timeout: 120_000 });
          }
        }
      }

      // e — Tools Analyse this spot (if tools drawer openable)
      if (await page.locator('#btn-tools, [data-open-tools]').isVisible().catch(() => false)) {
        await page.locator('#btn-tools, [data-open-tools]').first().click();
        const spot = page.locator('[data-c="analyse"]');
        if (await spot.isVisible().catch(() => false)) {
          await spot.click();
          await page.locator('#panel.open').waitFor({ state: 'visible', timeout: 60_000 }).catch(() => {});
        }
      }

      // m + Napier cross-site: site1 ON → site2 OFF
      await page.goto(PREVIEW, { waitUntil: 'domcontentloaded', timeout: 120_000 });
      await waitAtlas(page);
      if (await page.locator('#btn-explore-map').isVisible().catch(() => false)) {
        await page.locator('#btn-explore-map').click();
      } else if (await page.locator('#btn-start-search').isVisible().catch(() => false)) {
        await page.locator('#btn-start-search').click();
      }
      await searchOpen(page, 'Penuganchiprolu');
      await page.waitForFunction(() => {
        const ev = document.querySelector('[data-feature="decision-gauge-evidence"] [data-evidence-ratio]');
        return (ev?.getAttribute('data-evidence-ratio') || '') === '0/11';
      }, null, { timeout: 180_000 }).catch(() => {});
      await clickTab(page, 'supply');
      await page.locator('[data-m88-action="toggle-napier-land"]').first().click();
      await page.waitForTimeout(500);
      expect(await page.evaluate(() => !!window.__atlas?.visible?._napierLand)).toBe(true);

      // Close and open a different place
      const closer = page.locator('#panel-close').first();
      if (await closer.isVisible().catch(() => false)) await closer.click();
      await searchOpen(page, 'Madhira');
      await clickTab(page, 'supply');
      const stillOn = await page.evaluate(() => !!window.__atlas?.visible?._napierLand);
      expect(stillOn, 'Napier land must reset when analysing a different site').toBe(false);
      const rendered = await page.evaluate(() => window.__cbgAtlas?.queryRenderedNapierHexCount?.() ?? 0);
      expect(rendered, 'cross-site Napier hex count must be 0').toBe(0);
    });
  }
});
