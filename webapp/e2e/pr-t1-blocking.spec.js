/**
 * PR T1 blocking browser checks (preview or local preview with bypass).
 * Live-parity: golden Pin A / centres vs visible Decision chip + score.
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';

const PREVIEW = process.env.PREVIEW_URL || '';

const KNOWN_GATE_NAMES = new Set(['setback', 'flood', 'landuse', 'roadaccess', 'watercoursesetback', 'title']);

function normalizeGateKind(name) {
  return (name || '').toLowerCase().replace(/[^a-z]/g, '');
}

/** Must match sitescore.js HARD_GATE_KINDS (+ normalized casing). */
const HARD_GATE_KINDS = new Set(['setback', 'flood', 'landuse', 'roadaccess', 'watercoursesetback']);

const HOLDOUTS = [
  { name: 'holdout-h01', q: '15.912,79.620', holdoutGate: true },
  { name: 'holdout-h03', q: '18.950,78.100', holdoutGate: true },
  { name: 'holdout-h04', q: '17.550,81.200', holdoutGate: true },
  { name: 'holdout-h05', q: '16.100,77.900', holdoutGate: true },
  { name: 'holdout-h06', q: '19.200,79.800', holdoutGate: true },
  { name: 'holdout-h07', q: '13.100,78.600', holdoutGate: true },
  { name: 'holdout-h08', q: '17.208,79.017', holdoutGate: true },
  // H09 (Kotha Patnam): setback passes once Open Buildings tiles load; landUse stays pending until Land cover returns a pin grid sample (API may ship byRadius only when spatial raster fails — see landcover.js providerFailures).
  { name: 'holdout-h09', q: '15.400,80.100', holdoutGate: true },
  { name: 'holdout-h10', q: '14.224,79.370', holdoutGate: true },
  { name: 'holdout-h11', q: '17.903950,80.132822', holdoutGate: true },
];

const CASES = [
  { name: 'pin-a', q: '16.875506,80.222448', forbidStrong: false, expectNumericScore: true },
  { name: 'guntur-centre', q: '16.3067,80.4365', forbidStrong: true, cityGate: true },
  { name: 'vijayawada-centre', q: '16.5062,80.6480', forbidStrong: true, cityGate: true },
  { name: 'warangal-centre', q: '17.9784,79.5941', forbidStrong: true, cityGate: true },
  { name: 'tirupati-centre', q: '13.6288,79.4192', forbidStrong: true, cityGate: true },
  { name: 'kolleru', q: '16.62,81.2', forbidStrong: false },
  { name: 'kondapalli', q: '16.668135,80.544983', forbidStrong: false },
  { name: 'tz-gw-178900', q: '17.6500,78.9000', forbidStrong: false },
  { name: 'tz-gw-174312', q: '17.4312,79.1123', forbidStrong: false },
  { name: 'tz-gw-188271', q: '18.8210,78.7110', forbidStrong: false },
  ...HOLDOUTS,
];

async function readGateTable(page) {
  return page.evaluate(() => {
    const sec = document.querySelector('[data-feature="decision-gates"]');
    if (!sec) return [];
    return [...sec.querySelectorAll('tbody tr')].map((tr) => {
      const th = tr.querySelector('th[scope="row"]');
      const tds = [...tr.querySelectorAll('td')].map((td) => td.textContent.trim());
      return {
        kind: (th?.textContent || '').trim(),
        status: (tds[0] || '').toLowerCase(),
        detail: tds[1] || '',
      };
    });
  });
}

function setbackGateRow(gates) {
  return gates.find((g) => normalizeGateKind(g.kind) === 'setback') || null;
}

/** Meters from setback/habitation gate detail only (not road/power elsewhere). */
function metersFromSetbackDetail(detail) {
  if (!detail) return null;
  const within250 = detail.match(/within\s+(\d+(?:\.\d+)?)\s*m\b/i);
  if (within250) return Number(within250[1]);
  const km = detail.match(/(\d+(?:\.\d+)?)\s*km\b/i);
  if (km) return Number(km[1]) * 1000;
  const m = detail.match(/(\d+(?:\.\d+)?)\s*m\b/i);
  if (m) return Number(m[1]);
  return null;
}

function hardGateBlocksScore(gates) {
  return gates.some((g) => {
    const kind = normalizeGateKind(g.kind);
    return HARD_GATE_KINDS.has(kind) && (g.status === 'fail' || g.status === 'pending');
  });
}

/** Sources finished and setback gate left pending (clear fail, not a 180 s spin). */
async function waitAnalysisSettled(page, { needFinalVerdict = false } = {}) {
  await page.waitForFunction((finalOnly) => {
    const panelText = document.getElementById('panel')?.innerText || '';
    if (/Checking live sources/i.test(panelText)) return false;
    const h1 = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim() || '';
    if (/Checking live sources/i.test(h1)) return false;
    if (finalOnly && /^Provisional\b/i.test(h1)) return false;
    const sec = document.querySelector('[data-feature="decision-gates"]');
    if (!sec) return false;
    const rows = [...sec.querySelectorAll('tbody tr')];
    return rows.length > 0;
  }, needFinalVerdict, { timeout: 180_000 });
}

/** Open Buildings / OSM: holdout + city tests need setback settled (other hard gates may stay pending on preview). */
async function waitSetbackSettled(page) {
  await page.waitForFunction(() => {
    const sec = document.querySelector('[data-feature="decision-gates"]');
    if (!sec) return false;
    const rows = [...sec.querySelectorAll('tbody tr')];
    const setback = rows.find((tr) => {
      const kind = (tr.querySelector('th[scope="row"]')?.textContent || '').toLowerCase().replace(/[^a-z]/g, '');
      return kind === 'setback';
    });
    if (!setback) return false;
    const st = (setback.querySelectorAll('td')[0]?.textContent || '').toLowerCase().trim();
    return st && st !== 'pending';
  }, null, { timeout: 120_000 });
}

async function waitDecisionReady(page, opts = {}) {
  const { outside = false, expectNumericScore = false } = opts;
  if (outside) {
    await page.waitForFunction(() => {
      const shell = document.querySelector('.m88-shell')?.innerText || '';
      const panel = document.getElementById('panel')?.innerText || '';
      return /outside coverage|not within an Andhra Pradesh or Telangana mandal/i.test(shell)
        || /outside coverage|not within an Andhra Pradesh or Telangana mandal/i.test(panel);
    }, null, { timeout: 30_000 });
    return;
  }
  await waitAnalysisSettled(page, { needFinalVerdict: true });
  if (expectNumericScore) {
    await page.waitForFunction(() => {
      const gauge = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num');
      const txt = (gauge?.textContent || '').trim();
      return /^\d+/.test(txt);
    }, null, { timeout: 60_000 });
  }
}

async function assertScoreHiddenWhileGate(page, label) {
  const gaugeScore = (await page.locator('[data-feature="decision-gauge-score"] strong.m88-num').innerText()).trim();
  expect(gaugeScore, `${label}: site gauge must not show a numeric score`).toMatch(/^—/);
  const peekScore = (await page.locator('.m88-peek-score').innerText()).trim();
  expect(peekScore, `${label}: peek must not show a leading digit score`).not.toMatch(/^\d/);
  const body = await page.locator('#panel.open').innerText();
  expect(body).not.toMatch(/Site · Strong/i);
}

async function openSite(page, q) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await gotoDirectSite(page, PREVIEW, q);
}

for (const c of CASES) {
  test(`T1 blocking ${c.name}`, async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e?.message || e)));
    await openSite(page, c.q);
    await waitDecisionReady(page, { expectNumericScore: !!c.expectNumericScore });
    await page.waitForFunction(
      () => (window.__cbgAtlas?.queryRenderedNapierHexCount?.() ?? 0) === 0,
      null,
      { timeout: 60_000 },
    );
    const napierHex = await page.evaluate(() => window.__cbgAtlas?.queryRenderedNapierHexCount?.() ?? 0);
    expect(napierHex).toBe(0);

    if (c.holdoutGate || c.cityGate) await waitSetbackSettled(page);
    const gates = await readGateTable(page);
    for (const g of gates) {
      expect(
        KNOWN_GATE_NAMES.has(normalizeGateKind(g.kind)),
        `${c.name}: unknown gate row label "${g.kind}"`,
      ).toBe(true);
    }
    const setback = setbackGateRow(gates);
    const verdict = (await page.locator('[data-feature="decision-verdict"] h1').innerText()).trim();

    if (hardGateBlocksScore(gates) || /Not feasible/i.test(verdict)) {
      await assertScoreHiddenWhileGate(page, c.name);
    }

    if (c.forbidStrong) {
      expect(verdict).not.toMatch(/Site · Strong/i);
    }

    if (c.cityGate) {
      expect(setback, `${c.name}: need setback gate row`).toBeTruthy();
      expect(setback.status, `${c.name}: city must not stay pending — bitmap not in?`).not.toBe('pending');
      expect(verdict, `${c.name}: verdict after settled gates`).toMatch(/Not feasible/i);
      expect(verdict).not.toMatch(/Provisional|Checking live sources/i);
      expect(verdict).not.toMatch(/Not yet verified:/i);
      const m = metersFromSetbackDetail(setback.detail);
      expect(m, `${c.name}: setback/habitation distance from gate detail: ${setback.detail}`).not.toBeNull();
      expect(m, `${c.name}: city centre must fail inside 250 m band`).toBeLessThan(250);
    }

    if (c.holdoutGate) {
      expect(setback, `${c.name}: setback gate row`).toBeTruthy();
      expect(['pass', 'fail', 'review'], `${c.name}: setback status ${setback.status}`).toContain(setback.status);
      expect(setback.status).not.toBe('pending');
    }

    if (c.name === 'pin-a') {
      expect(setback, 'pin-a: setback gate row').toBeTruthy();
      expect(setback.status, 'pin-a: setback must settle').not.toBe('pending');
      if (hardGateBlocksScore(gates)) {
        await assertScoreHiddenWhileGate(page, c.name);
      } else {
        const gaugeScore = (await page.locator('[data-feature="decision-gauge-score"] strong.m88-num').innerText()).trim();
        expect(gaugeScore).toMatch(/^\d+/);
      }
    }
    expect(pageErrors, `pageerror on ${c.name}: ${pageErrors.join(' | ')}`).toEqual([]);
  });
}

test('Holdout H02 outside mandal — no verdict', async ({ page }) => {
  await openSite(page, '14.200,77.350');
  await waitDecisionReady(page, { outside: true });
  const h1 = (await page.locator('.m88-shell h1, [data-feature="decision-verdict"] h1').first().innerText()).trim();
  expect(h1).toMatch(/Outside coverage|not within an Andhra Pradesh or Telangana mandal/i);
  await expect(page.locator('[data-feature="decision-gates"]')).toHaveCount(0);
});

test('Mumbai outside — no site rings', async ({ page }) => {
  await openSite(page, '19.0760,72.8777');
  await waitDecisionReady(page, { outside: true });
  await page.waitForFunction(() => window.__atlas?.visible?._rings !== true, null, { timeout: 30_000 });
  const rings = await page.evaluate(() => {
    const map = window.__atlas?.map;
    if (!map?.getSource) return { feats: -1, visOn: null };
    let feats = 0;
    try {
      const raw = map.getSource('ov-rings')?._data;
      feats = raw?.features?.length ?? 0;
    } catch { /* */ }
    const visOn = window.__atlas?.visible?._rings === true;
    return { feats, visOn };
  });
  expect(rings.feats).toBe(0);
  expect(rings.visOn).toBe(false);
});