/**
 * UI 9.4-S1.1 Item 0 — framePadding must not throw on phone; sheet bottom pad > 0.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  framePadding,
  isPhoneViewport,
  isNarrowLegendViewport,
} from '../src/map-modes.js';

function stubPhoneViewport(width = 390, height = 844) {
  const panel = {
    classList: {
      _s: new Set(['open']),
      contains(c) { return this._s.has(c); },
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
    },
    dataset: { sheetSnap: 'half' },
    getBoundingClientRect() {
      // Half sheet ≈ 60% of 844 ≈ 506
      return { width, height: Math.round(height * 0.6), top: height * 0.4, left: 0, bottom: height, right: width };
    },
  };
  const bodyClass = {
    _s: new Set(['m88-sheet-mode']),
    contains(c) { return this._s.has(c); },
    add(c) { this._s.add(c); },
    remove(c) { this._s.delete(c); },
  };
  globalThis.window = {
    innerWidth: width,
    innerHeight: height,
    matchMedia(q) {
      const max = /max-width:\s*(\d+)px/.exec(q);
      const min = /min-width:\s*(\d+)px/.exec(q);
      let matches = true;
      if (max) matches = matches && width <= +max[1];
      if (min) matches = matches && width >= +min[1];
      return { matches, media: q };
    },
  };
  globalThis.document = {
    body: { classList: bodyClass },
    getElementById(id) {
      if (id === 'panel') return panel;
      return null;
    },
  };
  return { panel, bodyClass };
}

test('isPhoneViewport (<640) is distinct from isNarrowLegendViewport (<1024)', () => {
  stubPhoneViewport(390, 844);
  assert.equal(isPhoneViewport(), true);
  assert.equal(isNarrowLegendViewport(), true);

  stubPhoneViewport(800, 1180);
  assert.equal(isPhoneViewport(), false, 'tablet is not phone');
  assert.equal(isNarrowLegendViewport(), true, 'tablet still uses in-panel legend');

  stubPhoneViewport(1440, 900);
  assert.equal(isPhoneViewport(), false);
  assert.equal(isNarrowLegendViewport(), false);
});

test('framePadding at 390×844 with panel open → bottom > 0, no throw', () => {
  stubPhoneViewport(390, 844);
  let pad;
  assert.doesNotThrow(() => { pad = framePadding(); });
  assert.ok(pad.bottom > 0, `expected bottom padding > 0, got ${pad.bottom}`);
  assert.ok(pad.bottom >= 100, `sheet half should pad map above sheet, got ${pad.bottom}`);
});
