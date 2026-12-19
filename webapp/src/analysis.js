// Site analysis: the same offtake score as the research map, plus GA intake and competition.
//   Score = 45% nearness to a GAIL tap-off IP/SV (0 at 25 km)
//         + 35% operational CNG stations within 25 km (full at 6)
//         + 20% nearness to a city gate station (0 at 50 km)
// Feedstock, land, village-distance rules and road access are NOT in the score.
import { km, inPolygonFeature } from './lib/geo.js';
import { CLUSTER_RADIUS_KM } from './config/layers.js';
import { GAIL_OFFTAKE } from './config/boot-constants.js';
import { scoreBandColor } from './ui/score-band.js';

export const WEIGHTS = { tapoff: 0.45, cng: 0.35, cgs: 0.2 };
export const LIMITS = { tapoffKm: 25, cngKm: 25, cngFull: 6, cgsKm: 50 };
// Registered plants this close to the same tap-off are counted as possible GAIL cluster partners (proximity, not membership).
export const TAP_CLUSTER_KM = 25;

let IDX = null;
const coords = f => f.geometry.coordinates;

export function buildIndex(app) {
  const all = id => (app.raw[id]?.features || []);
  const stateOf = pt => (app.states.find(s => inPolygonFeature(pt, s))?.properties.name) || '';
  const gaPts = [...all('plants'), ...all('cng'), ...all('mother'), ...all('cgs')]
    .filter(f => f.properties.ga_code)
    .map(f => ({ c: coords(f), ga: f.properties.ga_code, state: stateOf(coords(f)) }));
  IDX = {
    tapoff: all('ipsv').filter(f => f.properties.tapoff),
    ipsv: all('ipsv'),
    cngOp: all('cng').filter(f => f.properties.stage === 'Operational'),
    cgs: all('cgs'),
    mother: all('mother').filter(f => f.properties.status === 'Operational'),
    plants: all('plants'),
    gaPts, stateOf, ga: app.ga,
  };
  return IDX;
}

function nearest(list, pt) {
  let best = null, d = Infinity;
  for (const f of list) { const x = km(pt, coords(f)); if (x < d) { d = x; best = f; } }
  return { f: best, d };
}
function within(list, pt, r) {
  return list.map(f => ({ f, d: km(pt, coords(f)) })).filter(x => x.d <= r).sort((a, b) => a.d - b.d);
}

export function score(pt) {
  const P = Math.max(0, 1 - nearestD(IDX.tapoff, pt) / LIMITS.tapoffKm);
  let n = 0; for (const f of IDX.cngOp) if (km(pt, coords(f)) <= LIMITS.cngKm) n++;
  const C = Math.min(1, n / LIMITS.cngFull);
  const G = Math.max(0, 1 - nearestD(IDX.cgs, pt) / LIMITS.cgsKm);
  return { score: Math.round(100 * (WEIGHTS.tapoff * P + WEIGHTS.cng * C + WEIGHTS.cgs * G)), P, C, G, n25: n };
}
function nearestD(list, pt) { let d = Infinity; for (const f of list) { const x = km(pt, coords(f)); if (x < d) d = x; } return d; }

// District → GOBARdhan GA ids (from the GA names in gobardhan_ga_capacity_aptg.csv). Current and older district
// names both listed. Where a city GA sits inside a district GA, both are candidates and the nearer GA station decides.
const DISTRICT_GA = {
  khammam: ['9.68'], bhadradrikothagudem: ['9.68'], bhadradri: ['9.68'],
  hyderabad: ['99.09'], medchalmalkajgiri: ['9.72', '99.09'], rangareddy: ['9.72', '99.09'], vikarabad: ['9.72'],
  nalgonda: ['9.73'], suryapet: ['9.73'], yadadribhuvanagiri: ['9.73'],
  medak: ['9.71'], siddipet: ['9.71'], sangareddy: ['9.71', '99.09'],
  jangaon: ['9.70'], jayashankarbhupalpally: ['9.70'], jayashankarbhupalapally: ['9.70'], mahabubabad: ['9.70'], warangal: ['9.70'],
  warangalurban: ['9.70'], warangalrural: ['9.70'], hanumakonda: ['9.70'], hanamkonda: ['9.70'], mulugu: ['9.70'],
  jagtial: ['9.69'], peddapalli: ['9.69'], peddapally: ['9.69'], karimnagar: ['9.69'], rajannasircilla: ['9.69'],
  nizamabad: ['11.54'], adilabad: ['11.54'], nirmal: ['11.54'], mancherial: ['11.54'], komarambheemasifabad: ['11.54'], kumurambheemasifabad: ['11.54'], kamareddy: ['11.54'],
  jogulambagadwal: ['11.55'], nagarkurnool: ['11.55'], mahabubnagar: ['11.55'], narayanpet: ['11.55'], wanaparthy: ['11.55'],
  krishna: ['5.06', '99.06'], ntr: ['5.06', '99.06'], eluru: ['5.04', '5.06'],
  westgodavari: ['5.04'], eastgodavari: ['5.03', '1.04'], kakinada: ['5.03', '1.04'], konaseema: ['5.03'], drbrambedkarkonaseema: ['5.03'],
  guntur: ['11.01'], palnadu: ['11.01'], bapatla: ['11.01'], prakasam: ['11.01'], kurnool: ['11.01'], nandyal: ['11.01'],
  anantapur: ['10.01'], anantapuramu: ['10.01'], ananthapuramu: ['10.01'], srisathyasai: ['10.01'], kadapa: ['10.01'], ysrkadapa: ['10.01'], ysr: ['10.01'], annamayya: ['10.01', '10.03'],
  nellore: ['10.02'], spsrnellore: ['10.02'], sripottisriramulunellore: ['10.02'], tirupati: ['10.03', '10.02'], chittoor: ['10.03'],
  srikakulam: ['9.01'], visakhapatnam: ['9.01'], vizianagaram: ['9.01'], anakapalli: ['9.01'], allurisitharamaraju: ['9.01', '5.03'], parvathipurammanyam: ['9.01'],
};
const normDistrict = s => String(s || '').toLowerCase().replace(/\bdistrict\b/g, '').replace(/[^a-z]/g, '');

/** GA from the district name (Nominatim). Returns { code, how } or null when the district is not in the table. */
export function gaFromPlace(place, pt) {
  const cands = DISTRICT_GA[normDistrict(place?.district)];
  if (!cands) return null;
  let code = cands[0];
  if (cands.length > 1) {
    let d = Infinity;
    for (const g of IDX.gaPts) if (cands.includes(g.ga)) { const x = km(pt, g.c); if (x < d) { d = x; code = g.ga; } }
  }
  return { code, how: `district: ${place.district}${cands.length > 1 ? ` (GA ${cands.join(' or ')}, nearest station decides)` : ''}` };
}

/** The pin's GA plus adjacent GAs, approximated by the GAs of registered plants and gas stations within gaNeighbourKm. */
export function gaOptions(pt, gaCode, R = GAIL_OFFTAKE.gaNeighbourKm) {
  const codes = new Set([gaCode, ...IDX.gaPts.filter(g => km(pt, g.c) <= R).map(g => g.ga)].filter(Boolean));
  return [...codes].map(code => ({ code, own: code === gaCode, ...(IDX.ga?.[code] || {}) }));
}

export function analyse(pt, gaOverride, gaHowOverride, excludePlantId) {
  if (!IDX) throw new Error('index not built');
  const s = score(pt);
  const state = IDX.stateOf(pt);
  let gaCode = gaOverride, gaHow = gaHowOverride || 'site record';
  if (!gaCode) {
    const same = IDX.gaPts.filter(g => !state || g.state === state);
    let best = null, d = Infinity;
    for (const g of same) { const x = km(pt, g.c); if (x < d) { d = x; best = g; } }
    gaCode = best?.ga; gaHow = best ? `inferred from nearest station/plant (${d.toFixed(0)} km)` : '';
  }
  const candidates=IDX.plants.filter(f=>f.properties.id!==excludePlantId);
  const plants75 = within(candidates, pt, CLUSTER_RADIUS_KM);
  const tap = nearest(IDX.tapoff, pt), tapPlants = tap?.f ? within(candidates, coords(tap.f), TAP_CLUSTER_KM) : [];
  return {
    pt, state, ...s,
    ga: gaCode ? { code: gaCode, how: gaHow, ...(IDX.ga[gaCode] || {}) } : null,
    gaOptions: gaOptions(pt, gaCode),
    tapoff: nearest(IDX.tapoff, pt),
    ipsvNoTap: nearest(IDX.ipsv.filter(f => !f.properties.tapoff), pt),
    tapoff75: within(IDX.tapoff, pt, CLUSTER_RADIUS_KM),
    cgs: nearest(IDX.cgs, pt),
    mother: nearest(IDX.mother, pt),
    cng: nearest(IDX.cngOp, pt),
    cng25: within(IDX.cngOp, pt, 25),
    cng50: within(IDX.cngOp, pt, 50).length,
    cascadeOutlets: [...IDX.cngOp.map(f => ({ f, type: 'cng' })), ...IDX.mother.map(f => ({ f, type: 'mother' }))]
      .map(({ f, type }) => { const c = coords(f); return { d: +km(pt, c).toFixed(2), type, name: f.properties.name, operator: f.properties.operator, lon: c[0], lat: c[1] }; })
      .filter(o => o.d <= 120).sort((a, b) => a.d - b.d).slice(0, 80),
    plant: nearest(candidates, pt),
    plants75,
    plants75Tpd: plants75.reduce((a, x) => a + (x.f.properties.tpd || 0), 0),
    // All registered plants (for cascade outlet competition within 75 km of each station).
    cascadePlants: IDX.plants.map(f => { const c = coords(f); return { id: f.properties.id, name: f.properties.name, tpd: +f.properties.tpd || 0, status: f.properties.status, feedstock: f.properties.feedstock, lon: c[0], lat: c[1], d: +km(pt, c).toFixed(2) }; }),
    tapCluster: { radiusKm: TAP_CLUSTER_KM, plants: tapPlants.length, tpd: tapPlants.reduce((a, x) => a + (x.f.properties.tpd || 0), 0) },
  };
}

// Score grid for the opportunity overlay.
export function scoreGrid([w, s, e, n], step) {
  const feats = [];
  for (let la = s; la < n; la += step) for (let lo = w; lo < e; lo += step) {
    const c = [lo + step / 2, la + step / 2];
    const { score: v, n25 } = score(c);
    if (v < 20) continue;
    feats.push({
      type: 'Feature', properties: { score: v, n25 },
      geometry: { type: 'Polygon', coordinates: [[[lo, la], [lo + step, la], [lo + step, la + step], [lo, la + step], [lo, la]]] },
    });
  }
  return { type: 'FeatureCollection', features: feats };
}

/** Model 8.8 score colours (Strong / Good / Watch / Problem). */
export const scoreColor = v => scoreBandColor(v);
