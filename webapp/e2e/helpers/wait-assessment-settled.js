/**
 * Wait until headline + gauge stop changing (not Provisional / Checking / Confirming).
 * Returns ms since navigation start when the display last changed (excludes stable window).
 * @param {import('@playwright/test').Page} page
 */
export async function waitAssessmentSettled(page, { stableMs = 2000, timeout = 180_000, navStartMs } = {}) {
  if (Number.isFinite(navStartMs)) {
    await page.evaluate((t0) => { window.__perfNavStart = t0; }, navStartMs);
  }
  await page.waitForFunction(({ need }) => {
    const h = document.querySelector('[data-feature="decision-verdict"] h1')?.textContent?.trim()
      || document.querySelector('.m88-peek-verdict')?.textContent?.trim() || '';
    const g = document.querySelector('[data-feature="decision-gauge-score"] strong.m88-num')?.textContent?.trim()
      || document.querySelector('.m88-peek-score')?.textContent?.trim() || '';
    if (/Checking live sources|Confirming location|could not be confirmed/i.test(h)) {
      window.__assessSettle = null;
      return false;
    }
    if (/^Provisional\b/i.test(h) || /^Early estimate\b/i.test(h)) {
      window.__assessSettle = null;
      return false;
    }
    if (/^Not yet verified:/i.test(h)) {
      window.__assessSettle = null;
      return false;
    }
  if (/still loading/i.test(h) || /sources still loading/i.test(h)) {
      window.__assessSettle = null;
      return false;
    }
    const panelText = document.getElementById('panel')?.innerText || '';
    if (/still loading/i.test(panelText)) {
      window.__assessSettle = null;
      return false;
    }
    if (!h.length) return false;
    const gateFail = /Not feasible/i.test(h);
    const numericGauge = /^\d+$/.test(g);
    if (g === '—' || g === '–') {
      const sec = document.querySelector('[data-feature="decision-gates"]');
      const rows = sec ? [...sec.querySelectorAll('tbody tr')] : [];
      const hardPending = rows.some((tr) => {
        const kind = (tr.querySelector('th[scope="row"]')?.textContent || '').toLowerCase().replace(/[^a-z]/g, '');
        const st = (tr.querySelectorAll('td')[0]?.textContent || '').toLowerCase().trim();
        return ['setback', 'flood', 'landuse', 'roadaccess', 'watercoursesetback'].includes(kind) && st === 'pending';
      });
      if (hardPending) {
        window.__assessSettle = null;
        return false;
      }
    }
    if (!gateFail && !numericGauge) return false;
    const key = `${h}|${g}`;
    const now = Date.now();
    const prev = window.__assessSettle;
    if (!prev || prev.key !== key) {
      window.__assessSettle = { key, since: now, lastChangeMs: now };
      return false;
    }
    return now - prev.since >= need;
  }, { need: stableMs }, { timeout });

  return page.evaluate(() => {
    const nav = window.__perfNavStart ?? 0;
    const last = window.__assessSettle?.lastChangeMs ?? window.__assessSettle?.since ?? Date.now();
    return { lastChangeMs: nav ? Math.max(0, last - nav) : null, key: window.__assessSettle?.key || null };
  });
}