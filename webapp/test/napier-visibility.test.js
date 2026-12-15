import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import {
  bindNapierSite,
  clearNapierSite,
  getNapierSiteToggle,
  setNapierSiteToggle,
  napierLandDesired,
  applyNapierLandVisibility,
} from '../src/napier-visibility.js';

describe('napier-visibility', () => {
  beforeEach(() => {
    app.visible = { ...(app.visible || {}) };
    clearNapierSite();
  });

  it('defaults off and explore never shows hex', () => {
    assert.equal(getNapierSiteToggle(), false);
    assert.equal(napierLandDesired({ mode: 'explore', siteToggle: true }), false);
    assert.equal(napierLandDesired({ mode: 'site', siteToggle: false }), false);
  });

  it('site + toggle on is the only on-ramp', () => {
    assert.equal(napierLandDesired({ mode: 'site', siteToggle: true, tab: 'decision' }), true);
    assert.equal(napierLandDesired({ mode: 'site', siteToggle: true, tab: 'supply' }), true);
  });

  it('bindNapierSite resets toggle when the pin changes', () => {
    bindNapierSite([80.25, 16.88]);
    setNapierSiteToggle(true);
    assert.equal(getNapierSiteToggle(), true);
    bindNapierSite([80.37, 16.91]);
    assert.equal(getNapierSiteToggle(), false);
    assert.equal(app.visible._napierLand, false);
  });

  it('same pin bind keeps toggle', () => {
    bindNapierSite([80.25, 16.88]);
    setNapierSiteToggle(true);
    bindNapierSite([80.25, 16.88]);
    assert.equal(getNapierSiteToggle(), true);
  });

  it('applyNapierLandVisibility drives the applyFn from desired state', () => {
    const seen = [];
    bindNapierSite([80.25, 16.88]);
    applyNapierLandVisibility((d) => seen.push(d), { mode: 'site' });
    assert.deepEqual(seen, [false]);
    setNapierSiteToggle(true);
    applyNapierLandVisibility((d) => seen.push(d), { mode: 'site' });
    assert.deepEqual(seen, [false, true]);
  });
});
