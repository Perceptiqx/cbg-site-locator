import { app, toast } from './app.js';
import { store } from './lib/store.js';
import { prepareFeatures, applyFilters } from './mapcore.js';
import { getDraft } from './site-drafts.js';

export const changed = () => document.dispatchEvent(new CustomEvent('data-changed'));

const siteFeature = s => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
  properties: { id: s.id, name: s.name, label: s.name, user: true, status: 'Saved by you', precision: 'Placed on the map', notes: s.notes || '', inputs: s.inputs, snapshot: s.snapshot, liveSnapshots: s.liveSnapshots, _layer: 'sites' },
});

function syncSites() {
  const saved = store.get('userSites', []);
  app.raw.sites.features = saved.map(siteFeature);
  prepareFeatures('sites'); applyFilters('sites'); changed();
}

export const refreshUserSites = syncSites;
export function loadUserSites() { syncSites(); }

export function addUserSite([lon, lat], name) {
  const list = store.get('userSites', []);
  const draft = getDraft([lon, lat]);
  const s = { id: 'user-' + crypto.randomUUID(), name, lon: +lon.toFixed(6), lat: +lat.toFixed(6), inputs: draft?.inputs, snapshot: draft?.snapshot, liveSnapshots: draft?.liveSnapshots || undefined, updatedAt: new Date().toISOString() };
  list.push(s); if (!store.set('userSites', list)) { toast('Browser storage is full; site was not saved.', 5000); return null; } syncSites();
  toast(`Saved "${name}". It's in the compare table.`);
  return app.raw.sites.features.find(f => f.properties.id === s.id);
}

export function renameUserSite(id, name) {
  const list = store.get('userSites', []); const s = list.find(x => x.id === id); if (!s) return null;
  s.name = name; if (!store.set('userSites', list)) { toast('Rename could not be stored in this browser.', 5000); return null; } syncSites();
  return app.raw.sites.features.find(f => f.properties.id === id);
}

export function removeUserSite(id) {
  if (!store.set('userSites', store.get('userSites', []).filter(x => x.id !== id))) { toast('Removal could not be stored in this browser.', 5000); return false; }
  syncSites();
  return true;
}

export function exportSavedSites() {
  const list = store.get('userSites', []);
  const fc = { type: 'FeatureCollection', features: list.map(s => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] }, properties: { saved_site: true, id: s.id, name: s.name, notes: s.notes || '', inputs: s.inputs, snapshot: s.snapshot, liveSnapshots: s.liveSnapshots, updatedAt: s.updatedAt } })) };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(fc, null, 1)], { type: 'application/geo+json' }));
  a.download = 'cbg-saved-sites.geojson';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(`Exported ${list.length} saved sites`);
}
