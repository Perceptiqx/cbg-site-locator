const drafts = new Map();
const key = pt => pt.map(v => (+v).toFixed(6)).join(',');

export function draftKey(pt) {
  return key(pt);
}

export function getDraft(pt) {
  return drafts.get(key(pt));
}

export function putDraft(pt, value) {
  drafts.set(key(pt), value);
  return value;
}

export function draftsMap() {
  return drafts;
}
