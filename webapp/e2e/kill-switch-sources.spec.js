/**
 * T1.1 3d — one live source off at a time; panel settles with honest verdict (no infinite loading).
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';
import { installGoldenFixtureRoutes, killLiveSourceRoutes, killBuildingsRoutes } from './helpers/golden-fixture-routes.js';

/** Keep in sync with ENGINE_SOURCES in src/lib/source-trust.js */
const SOURCES = [
  { errKey: 'place', label: 'Location' },
  { errKey: 'land', label: 'Land cover' },
  { errKey: 'osm', label: 'Local map' },
  { errKey: 'buildings', label: 'Open Buildings' },
  { errKey: 'napierGrid', label: 'Napier tiles' },
  { errKey: 'gwCategory', label: 'Groundwater category' },
  { errKey: 'gwWellsSnap', label: 'Groundwater wells snapshot' },
  { errKey: 'rain', label: 'Climate' },
  { errKey: 'soil', label: 'Soil' },
  { errKey: 'flood', label: 'Flood screen' },
  { errKey: 'livestock', label: 'Cow dung sites' },
  { errKey: 'utilities', label: 'Utility GIS' },
  { errKey: 'industries', label: 'Industries' },
  { errKey: 'routes', label: 'Road routes' },
];

async function waitSettled(page) {
  await page.waitForFunction(() => {
    const body = document.getElementById('panel')?.innerText || '';
    return !/Checking live sources/i.test(body) && body.length > 80;
  }, null, { timeout: 180_000 });
}

for (const src of SOURCES) {
  test(`kill-switch ${src.errKey}`, async ({ page }) => {
    await installGoldenFixtureRoutes(page, 'A');
    if (src.errKey === 'buildings') await killBuildingsRoutes(page);
    else await killLiveSourceRoutes(page, src.errKey);
    await gotoDirectSite(page, process.env.PREVIEW_URL || '', '16.875506,80.222448');
    await waitSettled(page);
    const body = await page.locator('#panel.open').innerText();
    expect(body).not.toMatch(/Checking live sources/i);
    expect(body).toMatch(/Not yet verified|Not feasible|Feasible|Strong|unavailable|Outside coverage/i);
  });
}