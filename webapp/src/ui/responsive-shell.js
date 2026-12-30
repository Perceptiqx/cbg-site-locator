/**
 * Model 8.8.4 — sheet snaps, sticky mini-bar, table→cards enhancer, phone sub-sheets.
 * UI/layout only; never changes analysis numbers.
 */
import { store } from '../lib/store.js';

const SHEET_KEY = 'm88SheetSnap';
export const SNAPS = { peek: 28, half: 60, full: 100 };
export const SHEET_SNAP_NAMES = Object.keys(SNAPS);
const PHONE_MQ = '(max-width: 639px)';
const PORTRAIT_MQ = '(max-width: 1023px) and (orientation: portrait), (max-width: 639px)';

/** True only in a real browser DOM (skip Node/Vite harness stubs). */
function browserDom() {
  return typeof document?.getElementById === 'function'
    && typeof document?.createElement === 'function'
    && typeof document?.body?.classList?.toggle === 'function'
    && typeof window?.matchMedia === 'function';
}

export function isSheetMode() {
  return browserDom() && matchMedia(PORTRAIT_MQ).matches;
}

export function isPhone() {
  return browserDom() && matchMedia(PHONE_MQ).matches;
}

function panelEl() {
  return browserDom() ? document.getElementById('panel') : null;
}

function applySnap(snap) {
  const panel = panelEl();
  if (!panel) return;
  const next = SNAPS[snap] ? snap : 'half';
  panel.dataset.sheetSnap = next;
  panel.style.setProperty('--sheet-snap', String(SNAPS[next]));
  document.body.classList.toggle('m88-sheet-above-peek', next !== 'peek');
  store.set(SHEET_KEY, next);
}

export function rememberedSnap() {
  const saved = store.get(SHEET_KEY, 'half');
  return SNAPS[saved] ? saved : 'half';
}

/** Convert leftover tables in the four main tabs into card stacks (no hidden columns). */
export function enhanceTablesToCards(root) {
  if (!browserDom() || !root?.querySelectorAll) return;
  const views = [...root.querySelectorAll('[data-analysis-view="decision"], [data-analysis-view="money"], [data-analysis-view="site"], [data-analysis-view="todo"]')];
  for (const view of views) {
    if (!view?.querySelectorAll) continue;
    for (const wrap of [...view.querySelectorAll('.m88-scroll, .tbl-wrap')]) {
      if (wrap.nextElementSibling?.classList?.contains('m88-table-cards')) continue;
      if (wrap.closest?.('.m88-table-cards')) continue;
      const table = wrap.querySelector?.('table');
      if (!table?.querySelectorAll) continue;
      const heads = [...table.querySelectorAll('thead th')].map(th => th.textContent.trim());
      if (heads.length < 2) continue;
      const cards = document.createElement('div');
      cards.className = 'm88-table-cards';
      cards.dataset.feature = 'table-cards';
      for (const row of table.querySelectorAll('tbody tr')) {
        const cells = [...row.children];
        if (!cells.length) continue;
        const title = cells[0].textContent.trim() || 'Row';
        const article = document.createElement('article');
        article.className = 'm88-data-card';
        article.innerHTML = `<h3></h3><div class="m88-kv-list${cells.length > 3 ? ' m88-kv-grid' : ''}"></div>`;
        article.querySelector('h3').textContent = title;
        const list = article.querySelector('.m88-kv-list');
        cells.slice(1).forEach((td, i) => {
          const kv = document.createElement('div');
          kv.className = 'm88-kv';
          kv.innerHTML = `<span class="m88-lbl"></span><div class="m88-kv-val"></div>`;
          kv.querySelector('.m88-lbl').textContent = heads[i + 1] || '';
          kv.querySelector('.m88-kv-val').innerHTML = td.innerHTML;
          list.appendChild(kv);
        });
        cards.appendChild(article);
      }
      if (cards.children.length) wrap.after?.(cards);
    }
  }
  markScrollHints(root);
}

export function markScrollHints(root) {
  if (!browserDom()) return;
  const host = root || document;
  if (!host.querySelectorAll) return;
  for (const scroll of host.querySelectorAll('.m88-scroll')) {
    if (!scroll.querySelector) continue;
    const cue = scroll.querySelector('.m88-scroll-cue');
    const overflowing = (scroll.scrollWidth || 0) > (scroll.clientWidth || 0) + 8;
    scroll.classList?.toggle?.('m88-scroll-overflow', overflowing);
    if (cue) cue.hidden = !overflowing;
  }
}

/** Sticky mini-bar when the top bar scrolls out of the analysis viewport. */
export function bindMiniBar(panelBody) {
  if (!browserDom() || !panelBody?.addEventListener) return () => {};
  const shell = panelBody.querySelector?.('.m88-shell');
  const topbar = shell?.querySelector?.('.m88-topbar');
  const mini = topbar?.querySelector?.('.m88-mini-bar');
  if (!topbar || !mini) return () => {};
  const onScroll = () => {
    const collapsed = panelBody.scrollTop > 72;
    topbar.classList.toggle('m88-topbar-collapsed', collapsed);
    mini.hidden = !collapsed;
    mini.setAttribute('aria-hidden', String(!collapsed));
  };
  panelBody.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  return () => panelBody.removeEventListener?.('scroll', onScroll);
}

/** Phone fold-outs open as full-height sub-sheets with Back. */
export function bindSubsheets(root) {
  if (!browserDom() || !root?.addEventListener) return () => {};
  const onToggle = e => {
    const d = e.target;
    if (!d.matches?.('details.m88-subsheet')) return;
    if (!isPhone()) {
      d.classList.remove('m88-subsheet-open');
      document.body.classList.remove('m88-subsheet-active');
      return;
    }
    d.classList.toggle('m88-subsheet-open', d.open);
    document.body.classList.toggle('m88-subsheet-active', d.open);
  };
  const onClick = e => {
    const back = e.target.closest?.('[data-m88-subsheet-back]');
    if (!back) return;
    const d = back.closest('details.m88-subsheet');
    if (!d) return;
    e.preventDefault?.();
    d.open = false;
    d.classList.remove('m88-subsheet-open');
    document.body.classList.remove('m88-subsheet-active');
  };
  root.addEventListener('toggle', onToggle, true);
  root.addEventListener('click', onClick);
  return () => {
    root.removeEventListener?.('toggle', onToggle, true);
    root.removeEventListener?.('click', onClick);
    document.body.classList.remove('m88-subsheet-active');
  };
}

/** Drag handle snaps: peek / half / full. Swipe down on handle → peek (never hide pin). */
export function bindSheetDrag(panel = panelEl()) {
  if (!browserDom() || !panel?.querySelector) return () => {};
  const grab = panel.querySelector('.grab') || (() => {
    const g = document.createElement('div');
    g.className = 'grab';
    g.setAttribute('role', 'slider');
    g.setAttribute('aria-label', 'Resize analysis sheet');
    panel.insertBefore(g, panel.firstChild);
    return g;
  })();

  let startY = 0, startSnap = 'half', dragging = false, moved = false;

  const nearest = ratio => {
    const pct = ratio * 100;
    const entries = Object.entries(SNAPS);
    return entries.reduce((best, [name, v]) => Math.abs(v - pct) < Math.abs(SNAPS[best] - pct) ? name : best, 'half');
  };

  const onStart = e => {
    if (!isSheetMode() || !panel.classList.contains('open')) return;
    dragging = true;
    moved = false;
    startY = (e.touches ? e.touches[0].clientY : e.clientY);
    startSnap = panel.dataset.sheetSnap || rememberedSnap();
    panel.classList.add('m88-sheet-dragging');
    // Keep pointermove on the grab even when the cursor leaves it (mouse + Playwright).
    if (e.pointerId != null && typeof grab.setPointerCapture === 'function') {
      try { grab.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
  };
  const onMove = e => {
    if (!dragging) return;
    const y = e.touches ? e.touches[0].clientY : e.clientY;
    const dy = startY - y;
    if (Math.abs(dy) > 6) moved = true;
    const vh = window.innerHeight || 1;
    const base = SNAPS[startSnap] / 100;
    const next = Math.min(0.96, Math.max(0.22, base + dy / vh));
    panel.style.setProperty('--sheet-snap', String(Math.round(next * 100)));
    if (e.cancelable) e.preventDefault();
  };
  const onEnd = e => {
    if (!dragging) return;
    dragging = false;
    panel.classList.remove('m88-sheet-dragging');
    const y = e.changedTouches ? e.changedTouches[0].clientY : e.clientY;
    const dy = startY - y;
    // Tap (no drag) on grab: peek → half so tabs are reachable without a swipe.
    if (!moved) {
      if ((panel.dataset.sheetSnap || startSnap) === 'peek') applySnap('half');
      return;
    }
    // Swipe down on handle closes to peek, never fully hides.
    if (dy < -40) {
      applySnap('peek');
      return;
    }
    const vh = window.innerHeight || 1;
    const base = SNAPS[startSnap] / 100;
    applySnap(nearest(base + dy / vh));
  };

  grab.addEventListener('pointerdown', onStart);
  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onEnd);
  grab.addEventListener('touchstart', onStart, { passive: true });
  window.addEventListener('touchmove', onMove, { passive: false });
  window.addEventListener('touchend', onEnd);

  // Peek strip is the expand affordance — tap opens tabs (half). Product path for phone UX.
  const onPeekActivate = e => {
    if (!isSheetMode() || !panel.classList.contains('open')) return;
    if ((panel.dataset.sheetSnap || 'peek') !== 'peek') return;
    if (!e.target.closest?.('.m88-peek')) return;
    e.preventDefault?.();
    applySnap('half');
  };
  const onPeekKey = e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (!e.target.closest?.('.m88-peek')) return;
    onPeekActivate(e);
  };
  panel.addEventListener('click', onPeekActivate);
  panel.addEventListener('keydown', onPeekKey);

  const syncMode = () => {
    document.body.classList.toggle('m88-sheet-mode', isSheetMode());
    if (isSheetMode() && panel.classList.contains('open')) applySnap(panel.dataset.sheetSnap || rememberedSnap());
    else {
      panel.style.removeProperty('--sheet-snap');
      document.body.classList.remove('m88-sheet-above-peek');
    }
  };
  syncMode();
  const mq = matchMedia(PORTRAIT_MQ);
  mq.addEventListener?.('change', syncMode);
  window.addEventListener('orientationchange', syncMode);
  window.addEventListener('resize', () => {
    markScrollHints(document.getElementById('feas'));
    syncMode();
  });

  return () => {
    mq.removeEventListener?.('change', syncMode);
    panel.removeEventListener('click', onPeekActivate);
    panel.removeEventListener('keydown', onPeekKey);
  };
}

/**
 * Open the phone/tablet sheet. Prefer snap:'peek' after a search so the map stays
 * visible with name/score/margin/bankable/evidence only.
 */
export function openSheet(panel = panelEl(), { snap } = {}) {
  if (!browserDom() || !panel) return;
  const sheet = isSheetMode();
  document.body.classList.toggle('m88-sheet-mode', sheet);
  if (sheet) applySnap(snap || panel.dataset.sheetSnap || 'peek');
  else {
    panel.style.removeProperty('--sheet-snap');
    delete panel.dataset.sheetSnap;
    document.body.classList.remove('m88-sheet-above-peek');
  }
}

/** Raise peek → half/full so tab content (Ledger footer, Checks, …) is actually visible. */
export function raiseSheetForContent(minSnap = 'half') {
  if (!browserDom() || !isSheetMode()) return;
  const panel = panelEl();
  if (!panel?.classList.contains('open')) return;
  const order = ['peek', 'half', 'full'];
  const cur = panel.dataset.sheetSnap || 'peek';
  const want = SNAPS[minSnap] ? minSnap : 'half';
  if (order.indexOf(cur) < order.indexOf(want)) applySnap(want);
}

export function wireResponsiveShell(feasEl) {
  if (!browserDom() || !feasEl?.addEventListener) return () => {};
  const panelBody = feasEl.closest?.('#panel-body') || document.getElementById('panel-body');
  enhanceTablesToCards(feasEl);
  const unMini = bindMiniBar(panelBody);
  const unSub = bindSubsheets(feasEl);
  // Keep inputs above the on-screen keyboard.
  const onFocus = e => {
    const input = e.target.closest?.('input, textarea, select');
    if (!input || !panelBody?.style) return;
    const vv = window.visualViewport?.height || window.innerHeight || 0;
    requestAnimationFrame(() => {
      if (typeof input.getBoundingClientRect === 'function' && input.getBoundingClientRect().bottom > vv - 12) {
        input.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      }
      panelBody.style.paddingBottom = '';
    });
  };
  feasEl.addEventListener('focusin', onFocus);
  return () => {
    unMini();
    unSub();
    feasEl.removeEventListener?.('focusin', onFocus);
  };
}
