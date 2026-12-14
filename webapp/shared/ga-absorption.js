// Derived GA station absorption dataset per GOBARdhan Handbook cl. 5.2.1-5.2.5.
import LIBRARY from '../public/data/feedstock_library.json' with { type: 'json' };

const BAND = LIBRARY.globals.ga_station_absorption_band.value;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = v => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);

export function deriveGaStationAbsorption(gobardhanSnapshot, cgdStationsSnapshot, band = BAND) {
  const rawGa = gobardhanSnapshot?.ga;
  const gaMap = Array.isArray(rawGa)
    ? Object.fromEntries(rawGa.filter(g => g?.gaId || g?.id).map(g => [String(g.gaId || g.id), g]))
    : (rawGa || {});
  const stations = Array.isArray(cgdStationsSnapshot?.stations)
    ? cgdStationsSnapshot.stations
    : Array.isArray(cgdStationsSnapshot?.records)
      ? cgdStationsSnapshot.records
      : [];

  const countsByGa = new Map();
  for (const s of stations) {
    const code = String(s.gaCode || s.ga_code || '').trim();
    if (!code) continue;
    const isOperational = /operational/i.test(String(s.status || s.stage || ''));
    const isRetail = ['CNG', 'DBS', 'mother'].includes(String(s.type || 'CNG'));
    if (!isOperational || !isRetail) continue;
    countsByGa.set(code, (countsByGa.get(code) || 0) + 1);
  }

  const rows = {};
  let withStations = 0;
  for (const [gaId, g] of Object.entries(gaMap)) {
    const minIntakeTpd = num(g.intake_tpd ?? g.intakeTpd ?? g.minIntakeTpd ?? g.intakeCapacityTpd);
    const committedTpd = num(g.committed_tpd ?? g.committedTpd ?? g.committedOfftakeTpd);
    const residualTpd = num(g.residual_tpd ?? g.residualTpd ?? g.residualCapacityTpd);
    const consumptionTpd = minIntakeTpd != null ? +(minIntakeTpd * band.consumptionMultiplier).toFixed(3) : null;
    const operationalStationsInGA = countsByGa.get(String(gaId)) || 0;
    if (operationalStationsInGA > 0) withStations++;

    let absorbPerStationKgDay = band.defaultKgDay;
    let absorbClamped = false;
    let absorbBasis = 'library default (no operational stations mapped in GA or missing intake)';
    if (operationalStationsInGA > 0 && minIntakeTpd != null) {
      const raw = (minIntakeTpd * 1000) / operationalStationsInGA;
      absorbPerStationKgDay = Math.round(clamp(raw, band.minKgDay, band.maxKgDay));
      absorbClamped = absorbPerStationKgDay !== Math.round(raw);
      absorbBasis = `intake (${minIntakeTpd} TPD) x 1000 / ${operationalStationsInGA} operational stations${absorbClamped ? ` clamped to [${band.minKgDay}, ${band.maxKgDay}]` : ''}`;
    }

    let residualPerStationKgDay = band.defaultKgDay;
    let residualClamped = false;
    if (residualTpd != null && residualTpd <= 0) {
      residualPerStationKgDay = 0;
    } else if (operationalStationsInGA > 0 && residualTpd != null) {
      const rawRes = (residualTpd * 1000) / operationalStationsInGA;
      residualPerStationKgDay = Math.round(clamp(rawRes, band.minKgDay, band.maxKgDay));
      residualClamped = residualPerStationKgDay !== Math.round(rawRes);
    }

    rows[gaId] = {
      gaId: String(gaId),
      gaName: g.name || g.gaName || '',
      state: g.state || g.stateName || '',
      cgd: g.cgd || g.cgdEntityName || '',
      minIntakeTpd,
      consumptionTpd,
      committedTpd,
      residualTpd,
      operationalStationsInGA,
      absorbPerStationKgDay,
      residualPerStationKgDay,
      absorbClamped,
      residualClamped,
      basis: absorbBasis,
      clause: 'H5/5.2.2',
    };
  }

  return {
    derivedAt: new Date().toISOString(),
    clause: 'H5/5.2.2',
    band,
    summary: { totalGAs: Object.keys(rows).length, gasWithOperationalStations: withStations },
    byGa: rows,
  };
}
