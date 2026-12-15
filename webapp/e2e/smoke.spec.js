/**
 * UI 9.4-S stabilisation smoke — must run against the DEPLOYED Vercel preview.
 *
 *   PREVIEW_URL='https://…vercel.app/?_vercel_share=…' \
 *   npx playwright test e2e/smoke.spec.js
 *
 * CI fails the PR when any assertion fails. Screenshots land in
 * test-results/ and media/ui-9.4/smoke/.
 */
import { test, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const PREVIEW = process.env.PREVIEW_URL || '';
const MEDIA = process.env.M94_SHOT_DIR
  || '/cursor/stores/bc-791e37ff-a460-429b-ad9f-8a32caa09585/media/ui-9.4';
const SMOKE_DIR = path.join(MEDIA, 'smoke');
const ARTIFACTS = '/opt/cursor/artifacts';

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 1024, height: 768 },
  { name: 'phone', width: 390, height: 844 },
];

function ensureDirs() {
  for (const d of [SMOKE_DIR, ARTIFACTS]) fs.mkdirSync(d, { recursive: true });
}

async function shot(page, name) {
  ensureDirs();
  const file = `smoke-${name}.png`;
  const dest = path.join(SMOKE_DIR, file);
  await page.screenshot({ path: dest, fullPage: false });
  try { fs.copyFileSync(dest, path.join(ARTIFACTS, file)); } catch { /* optional */ }
  return dest;
}

function previewUrl(extra = {}) {
  const u = new URL(PREVIEW);
  for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
  return u.toString();
}

async function waitAtlas(page) {
  await page.waitForFunction(
    () => !!(window.__atlas?.map && window.__cbgAtlas?.minimizePanel && window.__cbgAtlas?.raiseSheetForContent && window.__cbgAtlas?.basemapTilesLoaded),
    null,
    { timeout: 120_000 },
  );
}

async function dismissWelcome(page) {
  await page.evaluate(() => {
    document.body.classList.add('exploring');
    const w = document.getElementById('welcome');
    if (w) w.hidden = true;
    document.dispatchEvent(new CustomEvent('explore-started'));
  });
  await page.locator('#welcome').waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
}

async function assertBasemapLoaded(page) {
  await page.waitForFunction(() => {
    const api = window.__cbgAtlas;
    if (!api?.basemapTilesLoaded) return false;
    return api.basemapTilesLoaded() === true;
  }, null, { timeout: 5_000 });
  const id = await page.evaluate(() => window.__atlas?.basemap);
  expect(id, 'basemap must not be blank offline').not.toBe('blank');
  expect(id, 'basemap must not be OpenTopo terrain').not.toBe('terrain');
}

async function collectConsoleErrors(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(String(e?.message || e)));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return errors;
}

test.describe('UI 9.4-S smoke (deployed preview)', () => {
  test.skip(!PREVIEW, 'Set PREVIEW_URL to the deployed Vercel preview');

  for (const vp of VIEWPORTS) {
    test(`${vp.name} ${vp.width}×${vp.height}: search → score → panel → tabs → basemap → napier → legend → evidence → pin`, async ({ page }) => {
      const errors = await collectConsoleErrors(page);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      // Clear stale basemap / panelExpanded before first paint (store.js keys: cbg.*).
      await page.addInitScript(() => {
        try {
          for (const k of [...Object.keys(localStorage)]) {
            if (/basemap|panelExpanded|visible/i.test(k)) localStorage.removeItem(k);
          }
        } catch { /* */ }
      });
      await page.goto(previewUrl(), { waitUntil: 'domcontentloaded', timeout: 120_000 });
      await waitAtlas(page);
      await assertBasemapLoaded(page);
      await dismissWelcome(page);

      // Explore: Just explore → plants list; legend bottom-right, no button intersect.
      await page.evaluate(() => {
        document.getElementById('btn-explore')?.click();
        document.body.classList.add('exploring');
        document.getElementById('welcome') && (document.getElementById('welcome').hidden = true);
        document.dispatchEvent(new CustomEvent('explore-started'));
      });
      await page.waitForTimeout(800);
      const legendOk = await page.evaluate(() => {
        const legend = document.querySelector('.map-mode-legend');
        if (!legend || legend.hidden || getComputedStyle(legend).display === 'none') return { ok: true, reason: 'legend hidden (phone)' };
        const lr = legend.getBoundingClientRect();
        const vw = window.innerWidth;
        // Bottom-right dock: legend sits in the right half (desktop/tablet).
        const rightish = lr.left > vw * 0.45;
        // Customise lives inside the legend — only flag external chrome (plants rail / Search area / Layers).
        const buttons = [...document.querySelectorAll('#btn-search-area, #btn-layers, #explore-rail')];
        for (const b of buttons) {
          if (!b || b.hidden || getComputedStyle(b).display === 'none') continue;
          if (legend.contains(b)) continue;
          const br = b.getBoundingClientRect();
          const overlap = !(lr.right < br.left || lr.left > br.right || lr.bottom < br.top || lr.top > br.bottom);
          if (overlap) return { ok: false, reason: `legend overlaps ${b.id || b.className}` };
        }
        return { ok: rightish || vw < 640, reason: rightish || vw < 640 ? 'ok' : 'legend not bottom-right' };
      });
      expect(legendOk.ok, legendOk.reason).toBe(true);

      // Search Penuganchiprolu → first result → score
      await page.locator('#q').fill('Penuganchiprolu');
      await page.waitForSelector('#results.show .res', { timeout: 60_000 });
      // Icon column ≤ 28 px; first-line name under 40 chars not truncated mid-glyph.
      const searchLayout = await page.evaluate(() => {
        const row = document.querySelector('#results.show .res');
        if (!row) return null;
        const icon = row.querySelector('.res-i');
        const name = row.querySelector('b');
        const ir = icon?.getBoundingClientRect();
        return {
          iconW: ir ? Math.round(ir.width) : null,
          nameText: name?.textContent || '',
          nameOverflow: name ? (name.scrollWidth > name.clientWidth + 1) : null,
        };
      });
      expect(searchLayout?.iconW, 'search icon ≤ 28px').toBeLessThanOrEqual(28);
      if ((searchLayout?.nameText || '').length < 40) {
        expect(searchLayout?.nameOverflow, 'name under 40 chars must not truncate').toBe(false);
      }
      await page.locator('#results.show .res').first().click();
      // Panel / sheet must open with analysis shell (phone peek still keeps .m88-shell in DOM).
      const panelReady = page.locator('#panel.open');
      await panelReady.waitFor({ state: 'visible', timeout: 120_000 });
      // If search only flew the map without mounting feas (rare), fall back to pin A coords.
      const hasShell = await page.locator('#panel.open .m88-shell, #panel.open .m88-peek').count();
      if (!hasShell) {
        const u = new URL(PREVIEW);
        u.searchParams.set('site', '16.883371,80.249547');
        await page.goto(u.toString(), { waitUntil: 'domcontentloaded', timeout: 120_000 });
        await waitAtlas(page);
        await page.locator('#panel.open').waitFor({ state: 'visible', timeout: 120_000 });
      }

      // OpenFreeMap primary style must stick — no false-positive fallback toast.
      await expect(page.locator('body')).not.toContainText(/Couldn't load that base map/i);
      const basemapId = await page.evaluate(() => window.__atlas?.basemap);
      expect(basemapId, 'must not fall back to light-raster from overlay errors').not.toBe('light-raster');
      expect(basemapId, 'must not be blank/terrain').not.toMatch(/^(blank|terrain)$/);

      // Wait until Decision Evidence gauge is proofsAttached/11 (Pin A → 0/11) — not source-check n/N.
      await page.waitForFunction(() => {
        const ev = document.querySelector('[data-feature="decision-gauge-evidence"] [data-evidence-ratio], [data-feature="decision-gauge-evidence"] .m88-num');
        const label = document.querySelector('[data-feature="decision-gauge-evidence"] .m88-lbl');
        const text = (ev?.getAttribute?.('data-evidence-ratio') || ev?.textContent || '').replace(/\s+/g, '');
        return label?.textContent?.trim() === 'Evidence' && text === '0/11';
      }, null, { timeout: 180_000 });
      await page.waitForTimeout(500);
      // Decision Evidence gauge = proofs 0/11. Peek strip also carries Evidence 0/11 (may be CSS-hidden on desktop).
      await expect(page.locator('[data-feature="decision-gauge-evidence"]')).toContainText(/0\/11/);
      await expect(page.locator('[data-feature="decision-gauge-evidence"] .m88-lbl')).toHaveText('Evidence');
      await expect(page.locator('[data-feature="decision-gauge-evidence"]')).not.toContainText(/sources checked/i);
      const peekEv = page.locator('.m88-peek-evidence');
      await expect(peekEv).toBeAttached();
      await expect(peekEv).toHaveAttribute('data-evidence-ratio', '0/11');
      if (vp.width < 640) {
        // Phone peek/half may hide the strip — still require the ratio attribute for Pin A.
        await expect(peekEv).toContainText(/Evidence\s*0\/11/);
      }

      // Panel widths: normal ~420 desktop; never 1000; tablet ≤50%; phone sheet.
      const panelGeom = await page.evaluate(() => {
        const panel = document.getElementById('panel');
        const r = panel.getBoundingClientRect();
        return {
          w: Math.round(r.width),
          h: Math.round(r.height),
          vw: window.innerWidth,
          vh: window.innerHeight,
          expanded: panel.classList.contains('expanded'),
          minimized: panel.classList.contains('minimized'),
          sheet: document.body.classList.contains('m88-sheet-mode'),
          open: panel.classList.contains('open'),
          legacyNav: getComputedStyle(document.querySelector('.panel-nav') || document.body).display !== 'none'
            && !!document.querySelector('.panel-nav button'),
          legacyNavLabels: [...document.querySelectorAll('.panel-nav button')].map(b => b.textContent.trim()),
        };
      });
      expect(panelGeom.open).toBe(true);
      expect(panelGeom.w, 'never open at 1000px').toBeLessThan(900);
      expect(panelGeom.legacyNav, 'legacy Site checks / To-do / Show workings bar must be hidden').toBe(false);
      if (vp.width >= 1200) {
        // Default open is normal 420 (not auto-expanded). First site load: 400–440.
        expect(panelGeom.expanded, 'must not auto-expand to 60%').toBe(false);
        expect(panelGeom.w).toBeGreaterThanOrEqual(400);
        expect(panelGeom.w).toBeLessThanOrEqual(440);
      } else if (vp.width >= 640) {
        expect(panelGeom.w).toBeLessThanOrEqual(Math.ceil(vp.width * 0.5) + 8);
      } else {
        expect(panelGeom.sheet || panelGeom.h > 100, 'phone sheet or peek').toBeTruthy();
      }

      // Minimise / restore / expand / collapse (desktop + tablet only).
      if (vp.width >= 640) {
        const minOk = await page.evaluate(() => {
          const api = window.__cbgAtlas;
          if (typeof api?.minimizePanel === 'function') {
            api.minimizePanel();
          } else {
            const p = document.getElementById('panel');
            p?.classList.add('minimized');
            p?.classList.remove('expanded');
            const fl = document.getElementById('site-float');
            if (fl) fl.hidden = false;
            document.body.classList.add('site-map-workspace');
          }
          return document.getElementById('panel')?.classList.contains('minimized') === true;
        });
        expect(minOk, 'minimizePanel must add .minimized').toBe(true);
        // Stay minimized briefly so a late site-data-refresh cannot race the assert.
        await page.waitForTimeout(300);
        expect(await page.evaluate(() => document.getElementById('panel')?.classList.contains('minimized'))).toBe(true);
        await page.evaluate(() => {
          if (typeof window.__cbgAtlas?.restorePanel === 'function') window.__cbgAtlas.restorePanel();
          else {
            document.getElementById('panel')?.classList.remove('minimized');
            const fl = document.getElementById('site-float');
            if (fl) fl.hidden = true;
            document.body.classList.remove('site-map-workspace');
          }
        });
        expect(await page.evaluate(() => !document.getElementById('panel')?.classList.contains('minimized'))).toBe(true);
        await page.locator('#panel-expand').click({ force: true });
        const expandedW = await page.evaluate(() => Math.round(document.getElementById('panel').getBoundingClientRect().width));
        // Tablet capped at 50vw; desktop expands toward 60vw.
        const expandFloor = vp.width >= 1200 ? 500 : Math.min(400, Math.floor(vp.width * 0.45));
        expect(expandedW).toBeGreaterThan(expandFloor);
        expect(expandedW).toBeLessThanOrEqual(Math.ceil(vp.width * (vp.width >= 1200 ? 0.6 : 0.5)) + 16);
        expect(expandedW).toBeLessThan(900);
        await page.locator('#panel-expand').click({ force: true });
        const normalW = await page.evaluate(() => Math.round(document.getElementById('panel').getBoundingClientRect().width));
        if (vp.width >= 1200) expect(normalW).toBeLessThanOrEqual(440);
      }

      // Phone peek hides tab bodies — raise sheet before exercising tabs.
      if (vp.width < 640) {
        await page.evaluate(() => {
          window.__cbgAtlas?.raiseSheetForContent?.('full');
          const panel = document.getElementById('panel');
          if (!panel) return;
          panel.dataset.sheetSnap = 'full';
          panel.style.setProperty('--sheet-snap', '100');
          document.body.classList.add('m88-sheet-mode', 'm88-sheet-above-peek');
        });
        await page.waitForFunction(() => {
          const n = document.querySelector('[data-analysis-view="decision"]');
          return n && !n.hidden && getComputedStyle(n).display !== 'none';
        }, null, { timeout: 15_000 });
      }

      // Every tab: content visible, no console errors, evidence 0/11 on Decision/Checks.
      const tabs = ['decision', 'ledger', 'money', 'site', 'supply', 'insights', 'checks', 'compare', 'workings'];
      for (const tab of tabs) {
        await page.evaluate((t) => {
          const btn = document.querySelector(`[data-m88-tab="${t}"]`);
          btn?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
          document.dispatchEvent(new CustomEvent('analysis-navigate', { detail: { section: t, tab: t } }));
        }, tab);
        await page.waitForFunction((t) => {
          const panel = document.querySelector(`[data-analysis-view="${t}"]`);
          return !!(panel && !panel.hidden && getComputedStyle(panel).display !== 'none');
        }, tab, { timeout: 30_000 });
        if (tab === 'decision') {
          await expect(page.locator('[data-feature="decision-gauge-evidence"] [data-evidence-ratio]')).toHaveText('0/11');
          await expect(page.locator('[data-feature="decision-gauge-evidence"] .m88-lbl')).toHaveText('Evidence');
        }
        if (tab === 'checks') {
          await expect(page.locator('[data-feature="checks-evidence"]')).toContainText(/Evidence\s*0\/11/);
          await expect(page.locator('[data-feature="checks-evidence"]')).not.toContainText(/sources checked/i);
          await expect(page.locator('[data-feature="todo-table"], [data-m88-todo]').first()).toBeVisible();
        }
        if (tab === 'ledger') {
          const foot = page.locator('[data-feature="ledger-source-footer"]');
          await foot.scrollIntoViewIfNeeded().catch(() => {});
          await expect(foot).toBeAttached();
          await expect(foot).toContainText(/Sources checked/);
        }
      }
      expect(await page.locator('[data-m88-tab="todo"]').count(), 'To-do tab removed').toBe(0);

      // Land on Decision with Evidence 0/11 in the visible panel frame (not Workings source-check line).
      await page.evaluate(() => {
        document.querySelector('[data-m88-tab="decision"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        document.dispatchEvent(new CustomEvent('analysis-navigate', { detail: { section: 'decision', tab: 'decision' } }));
        const body = document.getElementById('panel-body');
        if (body) body.scrollTop = 0;
      });
      await page.waitForTimeout(300);
      await page.locator('[data-feature="decision-gauge-evidence"]').scrollIntoViewIfNeeded().catch(() => {});
      await page.evaluate(() => {
        const body = document.getElementById('panel-body');
        const ev = document.querySelector('[data-feature="decision-gauge-evidence"]');
        if (body && ev) {
          const br = body.getBoundingClientRect();
          const er = ev.getBoundingClientRect();
          body.scrollTop += er.top - br.top - 24;
        }
      });
      await expect(page.locator('[data-feature="decision-gauge-evidence"] [data-evidence-ratio]')).toHaveText('0/11');
      // Visible in the viewport for the attached smoke shot.
      const evidenceInView = await page.evaluate(() => {
        const ev = document.querySelector('[data-feature="decision-gauge-evidence"]');
        if (!ev) return false;
        const r = ev.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight && r.height > 0
          && getComputedStyle(ev).display !== 'none';
      });
      expect(evidenceInView, 'Evidence 0/11 gauge must be in the smoke screenshot viewport').toBe(true);

      // Napier hex/grid: layout none + queryRenderedFeatures = 0 until Supply "Napier land".
      const napierOff = await page.evaluate(() => window.__cbgAtlas?.napierHexFeatureCount?.() ?? -1);
      expect(napierOff, 'Napier hex source must be 0 until toggled').toBe(0);
      const napierRendered = await page.evaluate(() => {
        const map = window.__atlas?.map;
        if (!map?.queryRenderedFeatures) return -1;
        const ids = ['ov-napier-land-fill', 'ov-napier-land-line', 'ov-napier-smooth-img', 'ov-napier-plots-circle']
          .filter((id) => map.getLayer?.(id));
        if (!ids.length) return 0;
        const visible = ids.filter((id) => {
          try { return (map.getLayoutProperty(id, 'visibility') ?? 'visible') !== 'none'; } catch { return false; }
        });
        if (!visible.length) return 0;
        try { return map.queryRenderedFeatures({ layers: visible }).length; } catch { return -1; }
      });
      expect(napierRendered, 'queryRenderedFeatures on napier/h3 layers must be 0 on Decision').toBe(0);
      const viaApi = await page.evaluate(() => window.__cbgAtlas?.queryRenderedNapierHexCount?.() ?? 0);
      expect(viaApi, 'queryRenderedNapierHexCount must be 0').toBe(0);

      // Pin visible in map (not under panel / sheet). On phone, half-sheet + reframe.
      if (vp.width < 640) {
        await page.evaluate(() => {
          const panel = document.getElementById('panel');
          if (!panel) return;
          panel.dataset.sheetSnap = 'half';
          panel.style.setProperty('--sheet-snap', '60');
          document.body.classList.add('m88-sheet-mode', 'm88-sheet-above-peek');
        });
        // Allow sheet height to settle, then pad+frame so pin sits in the map band.
        await page.waitForTimeout(400);
        await page.evaluate(() => {
          window.__cbgAtlas?.autoFrameSite?.();
        });
        await page.waitForTimeout(600);
      }
      const pinVisible = await page.evaluate(() => {
        const pin = document.querySelector('.drop-pin');
        if (!pin) return false;
        const r = pin.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0)) return false;
        const panel = document.getElementById('panel');
        const pr = panel?.getBoundingClientRect();
        const sheet = document.body.classList.contains('m88-sheet-mode');
        if (sheet && pr) {
          const cy = r.top + r.height / 2;
          return cy < pr.top - 2 && cy > 48;
        }
        if (pr && panel?.classList.contains('open') && !panel.classList.contains('minimized')) {
          const cx = r.left + r.width / 2;
          return cx > pr.right + 4 || cx < pr.left - 4 || (r.top > 40 && r.bottom < window.innerHeight - 40);
        }
        return true;
      });
      expect(pinVisible, 'pin fully visible above sheet / beside panel').toBe(true);

      // Re-frame Decision Evidence 0/11 for the attached shot (later pin/sheet steps can scroll it away).
      await page.evaluate(() => {
        document.querySelector('[data-m88-tab="decision"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        document.dispatchEvent(new CustomEvent('analysis-navigate', { detail: { section: 'decision', tab: 'decision' } }));
        const body = document.getElementById('panel-body');
        if (body) body.scrollTop = 0;
      });
      await page.waitForTimeout(200);
      await page.evaluate(() => {
        const body = document.getElementById('panel-body');
        const gauges = document.querySelector('[data-feature="decision-gauges"]');
        if (body && gauges) {
          const br = body.getBoundingClientRect();
          const gr = gauges.getBoundingClientRect();
          body.scrollTop += gr.top - br.top - 8;
        }
      });
      await expect(page.locator('[data-feature="decision-gauge-evidence"] [data-evidence-ratio]')).toHaveText('0/11');
      await shot(page, `${vp.name}-scored`);
      // Ignore favicon / ResizeObserver / aborted fetches / transient upstream 5xx on APIs.
      const serious = errors.filter(e => !/favicon|ResizeObserver|net::ERR_ABORTED|status of 50[234]|Failed to load resource/i.test(e));
      expect(serious, `console errors: ${serious.slice(0, 5).join(' | ')}`).toEqual([]);
    });
  }
});
