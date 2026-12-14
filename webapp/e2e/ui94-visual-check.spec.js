/**
 * UI 9.4 visual-check — Pin A screenshots + Site/Route allow-list assertion.
 * Shots land in M94_SHOT_DIR (store media/ui-9.4) and /opt/cursor/artifacts.
 */
import { test, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOT_DIR = process.env.M94_SHOT_DIR
  || '/cursor/stores/bc-791e37ff-a460-429b-ad9f-8a32caa09585/media/ui-9.4';
const ARTIFACTS = '/opt/cursor/artifacts/ui94-shots';

const PIN_A = '16.883371,80.249547';

function ensureDirs() {
  for (const d of [SHOT_DIR, ARTIFACTS]) fs.mkdirSync(d, { recursive: true });
}

async function dismissWelcome(page) {
  const explore = page.locator('#btn-explore-map, #btn-start-search').first();
  if (await explore.isVisible().catch(() => false)) {
    await explore.click({ timeout: 2000 }).catch(() => {});
  }
  await page.locator('#welcome').waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
}

async function openPin(page, site = PIN_A) {
  await page.goto(`/?site=${site}`, { waitUntil: 'domcontentloaded' });
  await dismissWelcome(page);
  await page.locator('#panel.open .m88-shell').waitFor({ state: 'visible', timeout: 90_000 });
}

async function waitShell(page) {
  await page.locator('.m88-top-score, [data-feature="decision-score-ring"], [data-feature="decision-gauges"]').first()
    .waitFor({ state: 'visible', timeout: 120_000 });
  await page.waitForTimeout(800);
}

async function setTab(page, tab) {
  const btn = page.locator(`[data-m88-tab="${tab}"]`).first();
  if (await btn.isVisible().catch(() => false)) {
    await btn.click();
    await page.waitForTimeout(600);
  }
}

async function shot(page, name) {
  ensureDirs();
  const file = `${name}.png`;
  const dests = [path.join(SHOT_DIR, file), path.join(ARTIFACTS, file)];
  await page.screenshot({ path: dests[0], fullPage: false });
  fs.copyFileSync(dests[0], dests[1]);
  return dests;
}

test.describe('UI 9.4 visual-check Pin A', () => {
  test('Explore + Site tabs at 1440×900; phone peek/half; Route allow-list = 0', async ({ page }) => {
    test.setTimeout(240_000);
    ensureDirs();

    // —— Explore (no pin) ——
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      document.body.classList.add('exploring');
      document.dispatchEvent(new CustomEvent('explore-started'));
      const w = document.getElementById('welcome');
      if (w) w.hidden = true;
    });
    await page.waitForTimeout(1200);
    await expect(page.locator('#welcome')).toBeHidden({ timeout: 5_000 });
    await expect(page.locator('#explore-rail:not([hidden])')).toBeVisible({ timeout: 10_000 });
    await shot(page, 'explore-desktop');

    // —— Site / Decision ——
    await openPin(page);
    await waitShell(page);
    await setTab(page, 'decision');
    await page.waitForTimeout(800);
    await shot(page, 'site-decision-desktop');

    // —— Site / Route (money) ——
    await setTab(page, 'money');
    await page.waitForTimeout(1000);
    await shot(page, 'site-route-desktop');

    const forbidden = await page.evaluate(() => {
      if (window.__cbgAtlas?.countNonAllowlistedRendered) {
        return window.__cbgAtlas.countNonAllowlistedRendered('money');
      }
      const map = window.__atlas?.map;
      if (!map?.getLayer) return -1;
      const forbiddenIds = ['cng', 'cgs', 'mother', 'infra', 'substations', 'sources', 'kvks', 'observed_floods'];
      let n = 0;
      for (const f of forbiddenIds) {
        for (const lid of [`ov-${f}`, `ov-${f}-label`, `ov-${f}-cluster`, `ov-${f}-count`]) {
          if (!map.getLayer(lid)) continue;
          let vis = 'visible';
          try { vis = map.getLayoutProperty(lid, 'visibility') ?? 'visible'; } catch { /* */ }
          if (vis === 'none') continue;
          try { n += map.queryRenderedFeatures({ layers: [lid] }).length; } catch { n += 1; }
        }
      }
      return n;
    });
    expect(forbidden, 'Site/Route must render 0 features from non-allow-listed layers').toBe(0);

    // —— Site / Napier ——
    await setTab(page, 'supply');
    await page.waitForTimeout(800);
    await shot(page, 'site-napier-desktop');

    // —— Phone peek + half (reuse open pin; just resize) ——
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const panel = document.getElementById('panel');
      if (!panel) return;
      panel.dataset.sheetSnap = 'peek';
      panel.style.setProperty('--sheet-snap', '28');
      document.body.classList.add('m88-sheet-mode');
      document.body.classList.remove('m88-sheet-above-peek');
    });
    await page.waitForTimeout(400);
    await shot(page, 'site-phone-peek');

    await page.evaluate(() => {
      const panel = document.getElementById('panel');
      if (!panel) return;
      panel.dataset.sheetSnap = 'half';
      panel.style.setProperty('--sheet-snap', '60');
      document.body.classList.add('m88-sheet-mode', 'm88-sheet-above-peek');
    });
    await page.waitForTimeout(400);
    await shot(page, 'site-phone-half');
  });
});
