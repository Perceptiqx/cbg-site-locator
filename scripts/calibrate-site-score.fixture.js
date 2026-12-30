/**
 * Deterministic Model 8.5 calibration fixture.
 * Used only when calibrate-site-score.mjs is run with --fixture.
 */
export function calibrationPins() {
  const boxes = [
    { district: 'NTR', lat0: 16.70, lat1: 17.05, lon0: 80.35, lon1: 80.70 },
    { district: 'Krishna', lat0: 16.55, lat1: 16.95, lon0: 80.20, lon1: 80.55 },
    { district: 'Khammam', lat0: 16.95, lat1: 17.35, lon0: 79.95, lon1: 80.40 },
  ];
  const pins = [];
  for (const box of boxes) {
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      pins.push({
        id: `${box.district[0]}${i}${j}`,
        district: box.district,
        lat: box.lat0 + (box.lat1 - box.lat0) * (i + 0.5) / 4,
        lon: box.lon0 + (box.lon1 - box.lon0) * (j + 0.5) / 4,
      });
    }
  }
  return [{ id: 'A', district: 'NTR', lat: 16.883371, lon: 80.249547 }, ...pins].slice(0, 41);
}

export function fixtureLive(pin) {
  const wells = Array.from({ length: 6 }, (_, i) => ({
    name: `W${i}`, d: 1 + i * 2, lat: pin.lat, lon: pin.lon,
    latest: { depth: 6 + (pin.district === 'Khammam' ? 8 : 2) + i, t: '2026-11-25' },
    deepest: { depth: 12 + i }, dry_est: 10 + i,
    monthly: Array.from({ length: 8 }, () => ({ depth: 8 + i })),
    last_year: { depth: 7 + i }, age_days: 5,
  }));
  const crop = pin.district === 'Khammam' ? 0.25 : 0.5;
  return {
    place: { state: pin.district === 'Khammam' ? 'Telangana' : 'Andhra Pradesh', district: pin.district },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * crop }])) },
    gw: { stations: wells, category: { category: pin.district === 'Khammam' ? 'semi-critical' : 'safe' } },
    osm: {
      roads: [{ d: 0.5 + (pin.id === 'A' ? 0 : 1.5), class: 'primary' }],
      lines: [{ d: 2 + (pin.district === 'Khammam' ? 5 : 0), voltage_kv: 33, name: 'SS' }],
      substations: [{ d: 3, voltage_kv: 33, name: 'SS', kind: 'substation' }],
    },
    flood: { occurrencePct: 0, hand: pin.district === 'Khammam' ? 9 : 4, drainDistanceKm: 2 },
  };
}

export function fixtureAnalysis(pin) {
  const nearInj = pin.id === 'A' || (pin.district === 'NTR' && pin.lon < 80.4);
  const tap = nearInj ? 0.8 + Math.abs(pin.lat - 16.88) * 20 : 22 + Math.abs(pin.lat - 17) * 10;
  return {
    pt: [pin.lon, pin.lat],
    tapoff: { d: tap, f: { properties: { status: 'planned', name: nearInj ? 'MLV-7' : 'far', id: 'X' } } },
    cgs: { d: nearInj ? 35 : 55 },
    cng: { d: 8 }, mother: { d: 15 }, cng50: 4,
    ga: { code: pin.district === 'Khammam' ? '9.68' : '5.06', residual_tpd: pin.district === 'Khammam' ? 5.38 : 27.83 },
    tapCluster: { plants: nearInj ? 1 : 0, tpd: nearInj ? 12 : 0, radiusKm: 25 },
    cascadeOutlets: Array.from({ length: 6 }, (_, i) => ({ d: 10 + i * 8, type: 'cng', name: `O${i}`, absorptionKgDay: 800 })),
  };
}
