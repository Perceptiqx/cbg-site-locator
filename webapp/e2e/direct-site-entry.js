/**
 * Shared direct-URL site entry (entry-paths path f).
 * ?site= opens analysis without dismissing welcome — welcome auto-hides.
 */
import { expect } from '@playwright/test';
import { installSameOriginBypass } from './preview-bypass.js';

export async function clearUiPrefs(page) {
  await page.addInitScript(() => {
    for (const k of [...Object.keys(localStorage)]) {
      if (/basemap|panelExpanded|visible/i.test(k)) localStorage.removeItem(k);
    }
  });
}

export async function waitAtlas(page) {
  await page.waitForFunction(
    () => !!(window.__atlas?.map && window.__cbgAtlas?.basemapTilesLoaded),
    null,
    { timeout: 120_000 },
  );
}

/** Same contract as entry-paths.spec.js waitAnalysisOpen. */
export async function waitAnalysisOpen(page) {
  await expect(page.locator('#panel.open')).toBeVisible({ timeout: 120_000 });
  await page.locator('#panel.open .m88-shell, #panel.open .m88-peek').first()
    .waitFor({ state: 'attached', timeout: 120_000 });
}

/**
 * Navigate with ?site=lat,lon (preview or local).
 * @param {import('@playwright/test').Page} page
 * @param {string} previewBase PREVIEW_URL or ''
 * @param {string} latLon e.g. '16.875506,80.222448'
 */
export async function gotoDirectSite(page, previewBase, latLon) {
  await installSameOriginBypass(page);
  await clearUiPrefs(page);
  const base = previewBase || '/';
  const url = new URL(base, 'http://127.0.0.1');
  url.searchParams.set('site', latLon);
  const href = previewBase ? url.toString() : `/?site=${latLon}`;
  await page.goto(href, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await waitAtlas(page);
  await waitAnalysisOpen(page);
}