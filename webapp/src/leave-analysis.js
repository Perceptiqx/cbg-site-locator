// Leave-site confirmation while analysis is open: never silently drop the pin.
import { app, $ } from './app.js';
import { getDraft } from './site-state.js';
import { DEFAULTS } from './engine.js';
import { addUserSite, modal, closeModal } from './tools.js';
import { showPoint, closePanel } from './panel.js';
import { closeInspect } from './site-inspect.js';
import { isOutsideCatchment, resolveCatchmentRadiusKm } from './leave-analysis-core.js';

export { isOutsideCatchment, resolveCatchmentRadiusKm };

export function selectedAnalysisPoint() {
  if (app.selected?.point) return app.selected.point;
  if (app.selected?.f?.geometry?.type === 'Point') return app.selected.f.geometry.coordinates;
  return null;
}

export function currentCatchmentRadiusKm(point = selectedAnalysisPoint()) {
  const fromDom = +($('[data-float-custom]')?.value || $('input[data-rad-custom]')?.value);
  const draftR = point ? getDraft(point)?.inputs?.radius : null;
  return resolveCatchmentRadiusKm({ draftRadius: draftR, domRadius: fromDom, fallback: DEFAULTS.radius || 25 });
}

/**
 * Confirm leaving the open site analysis.
 * @returns {Promise<'cancel'|'analyse'|'save'>}
 */
export function confirmLeaveAnalysis({ nextPt, title } = {}) {
  return new Promise(resolve => {
    modal(`<h2>Leave this site analysis?</h2>
      <p>The open analysis will be gone. Save the pin first if you want it in the compare table later.</p>
      <div class="leave-actions" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px">
        <button type="button" class="btn-primary" data-leave="save">Save site for comparison</button>
        <button type="button" class="chip" data-leave="analyse">Analyse new location</button>
        <button type="button" class="chip" data-leave="cancel">Cancel</button>
      </div>`);
    const body = $('#modal-body');
    body.onclick = e => {
      const b = e.target.closest('[data-leave]');
      if (!b) return;
      const choice = b.dataset.leave;
      if (choice === 'cancel') {
        closeModal();
        resolve('cancel');
        return;
      }
      if (choice === 'save') {
        const site = selectedAnalysisPoint();
        const name = prompt('Name this candidate site', title || 'Saved site');
        if (!name) return;
        if (site) addUserSite(site, name.trim());
        closeModal();
        closeInspect();
        closePanel();
        if (nextPt) showPoint(nextPt);
        resolve('save');
        return;
      }
      if (choice === 'analyse') {
        closeModal();
        closeInspect();
        closePanel();
        if (nextPt) showPoint(nextPt);
        resolve('analyse');
      }
    };
  });
}
