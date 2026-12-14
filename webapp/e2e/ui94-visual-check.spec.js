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
const ARTIFACTS_ROOT = '/opt/cursor/artifacts';

const PIN_A = '16.883371,80.249547';

function ensureDirs() {
  for (const d of [SHOT_DIR, ARTIFACTS, ARTIFACTS_ROOT]) fs.mkdirSync(d, { recursive: true });
}

async function dismissWelcome(page) {
  await page.evaluate(() => {
    document.body.classList.add('exploring');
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
  // Prefer settled gauges; fall back once a score chip exists and loading copy is gone.
  await page.locator('[data-feature="decision-gauges"], .m88-top-score').first()
    .waitFor({ state: 'visible', timeout: 120_000 });
  const loading = page.locator('text=/Checking sources/i');
  try {
    await expect(loading).toHaveCount(0, { timeout: 90_000 });
  } catch { /* live APIs may stay partial */ }
  await page.locator('[data-feature="decision-gauge-evidence"], .m88-top-score').first()
    .waitFor({ state: 'visible', timeout: 30_000 });
  await page.waitForTimeout(600);
}

async function setTab(page, tab) {
  const btn = page.locator(`[data-m88-tab="${tab}"]`).first();
  await expect(btn).toBeVisible({ timeout: 15_000 });
  await btn.click();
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
  test('Explore + Site tabs at 1440×900; phone peek/half; Route allow-list = 0', async ({ page }) => {
    test.setTimeout(300_000);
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
    await waitDecisionReady(page);
    await setTab(page, 'decision');
    await page.evaluate(() => window.__cbgAtlas?.autoFrameSite?.());
    await page.waitForTimeout(900);
    await assertDesktopPanelFilled(page);
    await expect(page.locator('[data-feature="decision-gauge-evidence"]')).toContainText(/0\/11|Evidence/i);
    await shot(page, 'site-decision-desktop');

    // —— Site / Route (money) ——
    await setTab(page, 'money');
    await page.evaluate(() => window.__cbgAtlas?.autoFrameSite?.());
    await page.waitForTimeout(900);
    const panelH = await page.evaluate(() => Math.round(document.getElementById('panel')?.getBoundingClientRect().height || 0));
    expect(panelH, 'Route panel still full-height').toBeGreaterThanOrEqual(400);
    await shot(page, 'site-route-desktop');

    const forbidden = await page.evaluate(() => {
      if (window.__cbgAtlas?.countNonAllowlistedRendered) {
        return window.__cbgAtlas.countNonAllowlistedRendered('money');
      }
      return -1;
    });
    expect(forbidden, 'Site/Route must render 0 features from non-allow-listed layers').toBe(0);

    // —— Site / Napier ——
    await setTab(page, 'supply');
    await page.waitForTimeout(800);
    await shot(page, 'site-napier-desktop');

    // —— Phone: reopen pin at 390×844 so sheet mode boots cleanly ——
    await page.setViewportSize({ width: 390, height: 844 });
    await openPin(page);
    await waitDecisionReady(page);
    await setTab(page, 'decision');

    await setSheetSnap(page, 'peek');
    await assertBottomSheet(page, 'peek');
    await expect(page.locator('.m88-peek-evidence')).toContainText(/0\/11/);
    await shot(page, 'site-phone-peek');

    await setSheetSnap(page, 'half');
    await assertBottomSheet(page, 'half');
    await setTab(page, 'decision');
    await page.evaluate(() => {
      const tabs = document.querySelector('.m88-tabs');
      const body = document.getElementById('panel-body');
      if (tabs && body) {
        body.scrollTop = Math.max(0, tabs.offsetTop - 8);
      }
    });
    await page.waitForTimeout(400);
    await expect(page.locator('[data-m88-tab="decision"]')).toBeVisible();
    await expect(page.locator('[data-feature="decision-gauges"], [data-feature="decision-key-numbers"], [data-feature="decision-score-parts"]').first()).toBeVisible();
    await shot(page, 'site-phone-half');
  });
});
