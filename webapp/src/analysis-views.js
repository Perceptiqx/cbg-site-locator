export const ANALYSIS_VIEWS = [
  ['decision', 'Decision'], ['ledger', 'Score ledger'], ['money', 'Money'], ['site', 'Delivery & site'],
  ['supply', 'Napier supply'], ['insights', 'Insights'], ['checks', 'Checks & evidence'], ['compare', 'Compare'],
  ['workings', 'Show workings'],
];

const sections = {
  decision: ['overview', 'summary', 'full-detail'],
  ledger: ['ledger-factors', 'ledger-gates', 'ledger-detail'],
  money: ['economics', 'investment', 'workbench', 'breakdown', 'sensitivity'],
  site: ['feed', 'dung', 'mix', 'farms', 'sources', 'offtake', 'delivery', 'land-intelligence', 'water', 'power', 'utilities'],
  supply: ['supply-headlines', 'supply-map', 'supply-rings', 'supply-farmer', 'supply-villages', 'supply-guarantee'],
  insights: ['insights-crop', 'crop-insights'],
  // To-do merged into Checks (UI 9.4-S).
  checks: ['checks-summary', 'checks-table', 'todo-table', 'todo-bankable', 'todo-later', 'todo-ai', 'score', 'verify'],
  compare: ['compare-insights', 'compare-table'],
  workings: ['strategy', 'pricestack', 'evidence', 'ai'],
};
export function viewFor(section) {
  if (section === 'todo' || section?.startsWith('todo-')) return 'checks';
  return ANALYSIS_VIEWS.find(([id]) => id === section || section?.startsWith(id + '-') || sections[id].includes(section))?.[0] || 'workings';
}

export function applyAnalysisView(el, view) {
  for (const node of el.querySelectorAll?.('[data-analysis-view]') || []) {
    if (!node.dataset.analysisView) continue;
    node.hidden = node.dataset.analysisView !== view;
    node.setAttribute('aria-hidden', String(node.hidden));
    node.id = 'analysis-view-' + node.dataset.analysisView;
  }
  for (const tab of el.querySelectorAll?.('.m88-tabs [data-m88-tab]') || []) {
    if (!tab.dataset.m88Tab) continue;
    if (tab.dataset.m88Tab === view) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
    tab.setAttribute('aria-controls', 'analysis-view-' + tab.dataset.m88Tab);
    if (tab.dataset.m88Tab === view) tab.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  }
  for (const button of el.closest?.('#panel')?.querySelectorAll('[data-panel-jump]') || []) {
    const target = viewFor(button.dataset.panelJump), active = target === view;
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
    button.setAttribute('aria-controls', 'analysis-view-' + target);
    button.classList.toggle('active', active);
  }
}
