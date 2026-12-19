import { clearFocus } from './mapcore.js';

let focusEpoch = 0;
let shadeJob = 0;

export function bumpFocusEpoch() {
  focusEpoch += 1;
  shadeJob += 1;
  return focusEpoch;
}

export function currentFocusEpoch() {
  return focusEpoch;
}

export function bumpShadeJob() {
  shadeJob += 1;
  return shadeJob;
}

export function currentShadeJob() {
  return shadeJob;
}

export function resetFocus() {
  bumpFocusEpoch();
  clearFocus();
}
