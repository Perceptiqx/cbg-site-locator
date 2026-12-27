/**
 * T1.1 3d — one live source off at a time; blocked request, that source's row unavailable, gate/part not falsely passed.
 */
import { test, expect } from '@playwright/test';
import { gotoDirectSite } from './direct-site-entry.js';
import { installGoldenFixtureRoutes, killLiveSourceRoutes, killBuildingsRoutes } from './helpers/golden-fixture-routes.js';
import { waitAssessmentSettled } from './helpers/wait-assessment-settled.js';
import { ENGINE_SOURCES } from '../src/lib/source-trust.js';

/** Per-source outcome checks (label must match analysis-progress ANALYSIS_TASKS). */
const OUTCOME = {
  land: { gateKind: 'landuse', gateNotPass: true },
  flood: { gateKind: 'flood', gateNotPass: true },
  routes: { gateKind: 'roadaccess', gateNotPass: true },
  buildings: { gateKind: 'setback', gateNotPass: true },
  osm: { partLabel: 'Road access', gateKind: 'roadaccess', gateNotPass: true },
  gwCategory: { partLabel: 'Water for the plant' },
  gwWellsSnap: { partLabel: 'Water for the plant' },
  rain: { partLabel: 'Napier grass supply' },
  soil: { partLabel: 'Napier grass supply' },
  industries: { partLabel: 'Running cost here' },
  utilities: { partLabel: 'Running cost here' },
  livestock: { partLabel: 'Napier grass supply' },
  napierGrid: { partLabel: 'Napier grass supply' },
  place: { headline: /could not be confirmed|Confirming location/i },
};

const SOURCES = ENGINE_SOURCES.map((s) => ({ errKey: s.errKey, label: s.label }));

async function assertSourceUnavailable(page, label) {
  return page.evaluate((want) => {
    const spans = [...document.querySelectorAll('.progress-sources span')];
    const row = spans.find((el) => el.textContent?.includes(want));
    if (row) {
      const state = row.getAttribute('data-status') || '';
      return {
        ok: /unavailable|partial|skipped/i.test(state),
        state,
        text: row.textContent?.trim() || '',
        where: 'progress-sources',
      };
    }
    const gap = [...document.querySelectorAll('.progress-gaps li')].find((li) => li.textContent?.includes(want));
    if (gap) {
      return { ok: /unavailable|partial/i.test(gap.textContent || ''), text: gap.textContent?.trim() || '', where: 'progress-gaps' };
    }
    const panel = document.getElementById('panel')?.innerText || '';
    const esc = want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const hit = new RegExp(`${esc}[\\s\\S]{0,120}unavailable`, 'i').test(panel);
    return { ok: hit, text: panel.slice(0, 800), where: 'panel' };
  }, label);
}

async function readGates(page) {
  return page.evaluate(() => [...document.querySelectorAll('[data-feature="decision-gates"] tbody tr')].map((tr) => {
    const kind = (tr.querySelector('th[scope="row"]')?.textContent || '').toLowerCase().replace(/[^a-z]/g, '');
    const status = (tr.querySelectorAll('td')[0]?.textContent || '').toLowerCase().trim();
  return { kind, status, text: tr.textContent?.trim() || '' };
  }));
}

async function readPartScore(page, partLabel) {
  return page.evaluate((name) => {
    const root = document.querySelector('[data-feature="decision-score-parts"]');
    if (!root) return null;
    for (const tr of root.querySelectorAll('tbody tr')) {
      const th = tr.querySelector('th[scope="row"]')?.textContent?.trim();
      if (th !== name) continue;
      return tr.querySelectorAll('td')[1]?.textContent?.trim() || null;
    }
    return null;
  }, partLabel);
}

for (const src of SOURCES) {
  test(`kill-switch ${src.errKey}`, async ({ page }) => {
    const blocked = [];
    page.on('requestfailed', (req) => {
      const u = req.url();
      if (/\/api\/|\/data\//.test(u)) blocked.push(req.url());
    });
    page.on('response', (res) => {
      const u = res.url();
      if (res.status() >= 500 && /\/api\/|\/data\//.test(u)) blocked.push(`${res.status()} ${u}`);
    });

    await installGoldenFixtureRoutes(page, 'A');
    if (src.errKey === 'buildings') await killBuildingsRoutes(page);
    else await killLiveSourceRoutes(page, src.errKey);

    await gotoDirectSite(page, process.env.PREVIEW_URL || '', '16.875506,80.222448');
    let settled = false;
    try {
      await waitAssessmentSettled(page, { timeout: 240_000 });
      settled = true;
    } catch (e) {
      settled = false;
    }
    expect(settled, `${src.errKey}: assessment must settle or show explicit unavailable state`).toBe(true);

    expect(blocked.length, `${src.errKey}: expect a blocked /api or /data request`).toBeGreaterThan(0);

    await page.locator('details summary', { hasText: 'Source progress' }).click().catch(() => {});
    const srcRow = await assertSourceUnavailable(page, src.label);
    expect(srcRow.ok, `${src.label} unavailable (${srcRow.where}): ${srcRow.text?.slice(0, 200)}`).toBe(true);

    const panel = await page.locator('#panel.open').innerText();
    expect(panel).not.toMatch(/Checking live sources/i);

    const exp = OUTCOME[src.errKey];
    if (exp?.gateKind) {
      const gates = await readGates(page);
      const g = gates.find((x) => x.kind === exp.gateKind);
      if (g && exp.gateNotPass) expect(g.status, `${src.errKey} gate ${exp.gateKind}`).not.toBe('pass');
    }
    if (exp?.partLabel) {
      const part = await readPartScore(page, exp.partLabel);
      if (part) {
        expect(part, `${src.errKey} ${exp.partLabel} score cell`).not.toMatch(/^100\b/);
      }
    }
    if (exp?.headline) {
      const h1 = await page.locator('[data-feature="decision-verdict"] h1').innerText();
      expect(h1).toMatch(exp.headline);
    }
    if (src.errKey === 'routes') {
      expect(panel).not.toMatch(/Road routes.*\bpass\b/i);
    }
  });
}