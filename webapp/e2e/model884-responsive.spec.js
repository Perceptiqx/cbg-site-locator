/**
 * Model 8.8.4 — responsive layout checks for Pin A and Kadiri across viewports.
 */
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// Stable path (Playwright wipes test-results between runs).
const SHOT_DIR = process.env.M884_SHOT_DIR
  || '/opt/cursor/artifacts/model884-shots'
  || path.join(HERE, '../e2e/screenshots/model884');

const PINS = {
  A: { label: 'PinA', site: '16.883371,80.249547' },
  Kadiri: { label: 'Kadiri', site: '14.1716,78.1722' },
};

const VIEWPORTS = [
  { name: '375x667', width: 375, height: 667, phone: true },
  { name: '390x844', width: 390, height: 844, phone: true, shots: true },
  { name: '430x932', width: 430, height: 932, phone: true },
  { name: '768x1024', width: 768, height: 1024, phone: false, sheet: true },
  { name: '820x1180', width: 820, height: 1180, phone: false, sheet: true, shots: true },
  { name: '1024x768', width: 1024, height: 768, phone: false },
  { name: '1180x820', width: 1180, height: 820, phone: false, shots: true },
  { name: '1366x1024', width: 1366, height: 1024, phone: false },
  { name: '1440x900', width: 1440, height: 900, phone: false },
];

async function dismissWelcome(page) {
  const explore = page.locator('#btn-explore-map, #btn-start-search').first();
  if (await explore.isVisible().catch(() => false)) {
    await explore.click({ timeout: 2000 }).catch(() => {});
  }
  await page.locator('#welcome').waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
}

async function openPin(page, site) {
  await page.goto(`/?site=${site}`, { waitUntil: 'domcontentloaded' });
  await dismissWelcome(page);
  await page.locator('#panel.open .m88-shell').waitFor({ state: 'visible', timeout: 90_000 });
}

async function waitSources(page) {
  // Prefer settled sources; fall back after the shell has painted a score chip.
  await page.locator('.m88-top-score, [data-feature="decision-score-ring"]').first()
    .waitFor({ state: 'visible', timeout: 90_000 });
  const loading = page.locator('text=/still loading/i');
  try {
    await expect(loading).toHaveCount(0, { timeout: 120_000 });
  } catch {
    // Live APIs can stay partial offline; continue once the shell is interactive.
  }
  await page.waitForTimeout(500);
}

async function setPhonePeek(page) {
  await page.evaluate(() => {
    const panel = document.getElementById('panel');
    if (!panel) return;
    panel.dataset.sheetSnap = 'peek';
    panel.style.setProperty('--sheet-snap', '28');
    document.body.classList.add('m88-sheet-mode');
    document.body.classList.remove('m88-sheet-above-peek');
  });
}

async function setSheetSnap(page, snap = 'half') {
  await page.evaluate((next) => {
    const SNAPS = { peek: 28, half: 60, full: 100 };
    const panel = document.getElementById('panel');
    if (!panel) return;
    panel.dataset.sheetSnap = next;
    panel.style.setProperty('--sheet-snap', String(SNAPS[next] || 60));
    document.body.classList.add('m88-sheet-mode');
    document.body.classList.toggle('m88-sheet-above-peek', next !== 'peek');
  }, snap);
}

function boxesOverlap(a, b) {
  return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
}

async function assertLayout(page, { phone, sheet }) {
  const overflow = await page.evaluate(() => {
    const vw = window.innerWidth;
    const panel = document.getElementById('panel');
    const shell = document.querySelector('.m88-shell');
    // Ignore off-canvas chrome (#layers) and allow intentional horizontal tab scroll.
    const pageOverflow = [...document.querySelectorAll('body > *:not(#layers):not(#ctx):not(#drop)')]
      .some(el => {
        if (el.id === 'panel') return false;
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        return r.right > vw + 2 && !el.classList?.contains?.('maplibregl-canvas-container');
      });
    const workspaceOverflow = !!(shell && (
      (shell.scrollWidth > shell.clientWidth + 2
        && ![...shell.querySelectorAll('.m88-tabs, .m88-scroll')].some(s => s.scrollWidth > s.clientWidth))
      || (panel && panel.clientWidth > vw + 2)
    ));
    // Shell itself may host scroll regions; only fail if non-scroll content sticks out.
    let stickyOut = false;
    if (shell) {
      for (const el of shell.querySelectorAll('h1, h2, .m88-place, .m88-peek, .m88-tile, .m88-hero')) {
        const r = el.getBoundingClientRect();
        if (r.width && r.right > vw + 2) { stickyOut = true; break; }
      }
    }
    return { pageOverflow, workspaceOverflow: workspaceOverflow || stickyOut, vw, panelW: panel?.clientWidth };
  });
  expect(overflow.pageOverflow, `page horizontal overflow ${JSON.stringify(overflow)}`).toBe(false);
  expect(overflow.workspaceOverflow, `workspace horizontal overflow ${JSON.stringify(overflow)}`).toBe(false);

  const shortTargets = await page.evaluate(() => {
    const root = document.querySelector('#panel.open .m88-shell') || document;
    const bad = [];
    for (const el of root.querySelectorAll('button, a, summary.m88-btn, .m88-tab')) {
      if (el.closest('[hidden]') || el.getAttribute('aria-hidden') === 'true') continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      if (box.height < 43.5) bad.push({ tag: el.tagName, text: (el.textContent || '').trim().slice(0, 40), h: box.height });
    }
    return bad;
  });
  expect(shortTargets, `tap targets under 44px: ${JSON.stringify(shortTargets)}`).toEqual([]);

  // Map controls must not cover sheet content (hide/move when sheet is open).
  const overlap = await page.evaluate(() => {
    const panel = document.getElementById('panel');
    if (!panel || !panel.classList.contains('open')) return [];
    const workspace = panel.getBoundingClientRect();
    const hits = [];
    for (const el of document.querySelectorAll('.maplibregl-ctrl-group, .maplibregl-ctrl-compass, .maplibregl-ctrl-zoom-in, .maplibregl-ctrl-fullscreen, button.maplibregl-ctrl-geolocate')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      if (!(r.right <= workspace.left || r.left >= workspace.right || r.bottom <= workspace.top || r.top >= workspace.bottom)) {
        hits.push(el.className || el.tagName);
      }
    }
    return hits;
  });
  expect(overlap, `map controls overlapping workspace: ${overlap}`).toEqual([]);

  if (phone || sheet) {
    await setPhonePeek(page);
    await expect(page.locator('.m88-peek .m88-peek-verdict').first()).toBeVisible();
  }

  const chip = page.locator('.m88-top-score').first();
  await expect(chip).toBeVisible();
  if (!(phone || sheet)) {
    await expect(page.locator('[data-feature="decision-verdict"] h1').first()).toBeVisible();
  }

  const inView = await page.evaluate((mode) => {
    const body = document.getElementById('panel-body') || document.getElementById('panel');
    const bounds = body?.getBoundingClientRect() || { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth };
    const shown = el => {
      if (!el) return false;
      if (el.closest?.('[hidden]')) return false;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      // Intersects the visible analysis viewport (not scrolled away).
      return r.height > 0 && r.width > 0 && r.bottom > bounds.top + 2 && r.top < bounds.bottom - 2;
    };
    const pick = (sel) => [...document.querySelectorAll(sel)].find(shown);
    const chipEl = pick('.m88-top-score');
    const verdictEl = (mode.phone || mode.sheet)
      ? pick('.m88-peek-verdict')
      : pick('[data-feature="decision-verdict"] h1');
    return {
      chip: !!chipEl,
      verdict: !!verdictEl,
      scrollTop: body?.scrollTop || 0,
    };
  }, { phone, sheet: !!sheet });
  expect(inView.scrollTop, 'analysis scrolled away from top at load').toBeLessThan(40);
  expect(inView.chip, 'score chip visible without scrolling').toBe(true);
  expect(inView.verdict, 'verdict visible without scrolling').toBe(true);

  // Restore a usable sheet height for screenshots / further tab checks.
  if (phone || sheet) await setSheetSnap(page, 'half');

  if (phone) {
    const visibleTables = await page.evaluate(() => {
      const tabs = ['decision', 'money', 'site', 'todo'];
      const found = [];
      for (const id of tabs) {
        const view = document.querySelector(`[data-analysis-view="${id}"]`);
        if (!view || view.hidden) continue;
        for (const table of view.querySelectorAll('table')) {
          const style = getComputedStyle(table);
          if (style.display === 'none' || style.visibility === 'hidden') continue;
          const r = table.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) found.push(id);
        }
      }
      return found;
    });
    expect(visibleTables, `tables still visible on phone tabs: ${visibleTables}`).toEqual([]);
  }

  const tabRow = await page.evaluate(() => {
    const nav = document.querySelector('.m88-tabs');
    if (!nav) return { ok: false, reason: 'missing tabs' };
    const tabs = [...nav.querySelectorAll('.m88-tab')].filter(t => getComputedStyle(t).display !== 'none');
    if (tabs.length < 2) return { ok: false, reason: 'too few tabs' };
    const tops = tabs.map(t => Math.round(t.getBoundingClientRect().top));
    const sameRow = Math.max(...tops) - Math.min(...tops) <= 8;
    return { ok: sameRow, tops };
  });
  expect(tabRow.ok, `tab bar not a single row: ${JSON.stringify(tabRow)}`).toBe(true);
}

async function shot(page, pinLabel, vpName, tab) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const file = path.join(SHOT_DIR, `${pinLabel}-${vpName}-${tab}.png`);
  await page.locator('#panel.open').screenshot({ path: file });
  return file;
}

for (const [pinKey, pin] of Object.entries(PINS)) {
  for (const vp of VIEWPORTS) {
    test.describe(`${pin.label} @ ${vp.name}`, () => {
      test.use({ viewport: { width: vp.width, height: vp.height } });

      test(`layout asserts`, async ({ page }) => {
        await openPin(page, pin.site);
        await waitSources(page);
        // Decision tab at load
        await page.locator('.m88-tab[data-m88-tab="decision"]').click();
        await assertLayout(page, { phone: vp.phone, sheet: !!vp.sheet });

        if (vp.shots && pinKey === 'A') {
          // Full sheet / side panel so tab bodies are in frame (peek chrome alone looks identical).
          if (vp.phone || vp.sheet) await setSheetSnap(page, 'full');
          for (const tab of ['decision', 'money', 'todo']) {
            await page.locator(`.m88-tab[data-m88-tab="${tab}"]`).click();
            const view = page.locator(`[data-analysis-view="${tab}"]:not([hidden])`);
            await expect(view).toBeVisible();
            await page.locator('#panel-body').evaluate(el => { el.scrollTop = 0; });
            await page.waitForTimeout(500);
            const file = path.join(SHOT_DIR, `${pin.label}-${vp.name}-${tab}.png`);
            fs.mkdirSync(SHOT_DIR, { recursive: true });
            // Prefer the active tab body so Decision/Money/To-do are distinct on short sheets.
            const target = view;
            await target.screenshot({ path: file });
          }
        }
      });
    });
  }
}
