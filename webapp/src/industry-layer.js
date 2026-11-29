// Feasibility reference layer: researched reference points + public industry snapshot + industry
// records fetched for analysed pins. Categories, legend and filters come from the records present.
import { km, validPoint } from '../shared/industry-model.js';

export const CATEGORY_STYLE = {
  sugar: { label: 'Sugar processing', color: '#a142f4', glyph: 'S' },
  palm: { label: 'Oil-palm processing', color: '#e8710a', glyph: 'P' },
  distillery: { label: 'Distillery / brewery', color: '#c5221f', glyph: 'D' },
  dairy: { label: 'Dairy processing', color: '#1e8e3e', glyph: 'M' },
  feed: { label: 'Animal-feed processing', color: '#9e6b2f', glyph: 'F' },
  poultry: { label: 'Poultry', color: '#d56e0c', glyph: 'Y' },
  rice: { label: 'Rice milling', color: '#b8860b', glyph: 'R' },
  food: { label: 'Food / agro processing', color: '#33a852', glyph: 'A' },
  oil: { label: 'Edible-oil processing', color: '#c99a06', glyph: 'O' },
  thermal: { label: 'Industrial thermal user', color: '#5b6abf', glyph: 'T' },
  substation: { label: 'Substation', color: '#f9ab00', glyph: '⚡' },
  irrigation: { label: 'Irrigation project', color: '#12b5cb', glyph: 'W' },
  other: { label: 'Unclassified industry', color: '#80868b', glyph: '•' },
};
const LOCAL_KIND = { sugar_mill: 'sugar', palm_mill: 'palm', distillery: 'distillery', dairy: 'dairy', substation: 'substation', irrigation: 'irrigation' };
const ROLE = { feedstock: 'Feedstock lead', buyer: 'Gas buyer lead', unknown: 'Role unknown' };
const STATUS = { operating: 'Operating', allotted: 'Plot allotted (operation unknown)', proposed: 'Proposed', inactive: 'Inactive / closed', vacant: 'Vacant', unknown: 'Status unknown' };
const SOURCE = { apiic: 'APIIC plots', tgrac: 'TGRAC / TGIIC plots', ocmms: 'OCMMS consents', udyam: 'Udyam register', fssai: 'FSSAI', disclosures: 'Researched references', osm: 'OpenStreetMap', reference: 'Researched references' };

export const styleFor = id => CATEGORY_STYLE[id] || CATEGORY_STYLE.other;
export const industryIcon = p => { const s = styleFor(p.categoryId); return { shape: 'square', color: s.color, glyph: s.glyph }; };
export function industryLegend(features) {
  const seen = new Map();
  for (const f of features || []) { const id = f.properties.categoryId || 'other'; seen.set(id, (seen.get(id) || 0) + 1); }
  return [...seen].sort((a, b) => b[1] - a[1]).map(([id, n]) => [`${styleFor(id).label} (${n})`, styleFor(id).color]);
}

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function feature(point, props) { return { type: 'Feature', geometry: { type: 'Point', coordinates: point }, properties: props }; }

export function recordFeature(r, origin = 'snapshot') {
  if (!validPoint(r?.point)) return null;
  const categoryId = CATEGORY_STYLE[r.profile?.category] ? r.profile.category : 'other';
  return feature(r.point, {
    id: r.id, name: r.name || 'Unnamed industry', categoryId, category: styleFor(categoryId).label,
    role: ROLE[r.profile?.role] || ROLE.unknown, statusKind: r.statusKind || 'unknown', status: STATUS[r.statusKind] || STATUS.unknown,
    sourceName: SOURCE[r.sourceId] || r.sourceId || 'Unknown source', source: r.sourceUrl || '', sourceDate: r.sourceDate || '',
    district: r.district || '', state: r.state || '', activity: r.activity || '', residues: r.profile?.residues || '',
    capacity: r.capacityText || (r.capacityTpd ? r.capacityTpd + ' TPD' : ''), precision: r.locationPrecision || '', origin, kind: categoryId,
  });
}

function localFeature(f) {
  const p = f.properties || {}, categoryId = LOCAL_KIND[p.kind] || 'other';
  return feature(f.geometry.coordinates, {
    id: 'reference:' + (p.id || norm(p.name)), name: p.name, categoryId, category: styleFor(categoryId).label,
    role: ['substation', 'irrigation'].includes(categoryId) ? 'Utility reference' : ROLE.feedstock, statusKind: 'unknown',
    status: p.status || STATUS.unknown, sourceName: SOURCE.reference, source: p.source || '', operator: p.operator || '',
    district: p.district || '', state: p.state || '', capacity: p.capacity || '', precision: p.precision || '', notes: p.notes || '', origin: 'reference', kind: categoryId,
  });
}

// Same name within 1.5 km, or same id, is one facility. The more specific source wins (live > snapshot > reference).
export function mergeFeatures(base, extra) {
  const out = [...base], byId = new Map(out.map((f, i) => [f.properties.id, i]));
  for (const f of extra) {
    if (!f) continue;
    let i = byId.get(f.properties.id);
    if (i == null) i = out.findIndex(g => norm(g.properties.name) === norm(f.properties.name) && km(g.geometry.coordinates, f.geometry.coordinates) < 1.5);
    if (i >= 0) { out[i] = { ...f, properties: { ...out[i].properties, ...f.properties, notes: out[i].properties.notes || f.properties.notes } }; byId.set(f.properties.id, i); }
    else { byId.set(f.properties.id, out.length); out.push(f); }
  }
  return out;
}

export function buildIndustryLayer(localFC, snapshotRecords = []) {
  const refs = (localFC?.features || []).filter(f => validPoint(f.geometry?.coordinates)).map(localFeature);
  return { type: 'FeatureCollection', features: mergeFeatures(refs, snapshotRecords.map(r => recordFeature(r, 'snapshot'))) };
}
