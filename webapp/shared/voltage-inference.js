/**
 * Model 8.6 §3 — voltage inference for untagged substations/lines.
 * Labelled as estimate; DISCOM feasibility letter required before design.
 */

const DEFAULT_KV = {
  // Planning priors when no tagged neighbour exists (widens range; never invents a firm kV).
  substation: null,
  line: null,
};

/**
 * Infer voltage_kv for assets missing tags from nearest tagged neighbour.
 * @returns same list with voltage_inferred / voltage_step / discomCheck flags
 */
export function inferVoltages(substations = [], lines = [], { maxKm = 3 } = {}) {
  const taggedLines = lines.filter(l => Number.isFinite(l.voltage_kv) && l.voltage_kv > 0);
  const taggedSS = substations.filter(s => Number.isFinite(s.voltage_kv) && s.voltage_kv > 0);

  const nearestTagged = (at, pool) => {
    if (!at || !pool.length) return null;
    let best = null;
    for (const x of pool) {
      const d = Number.isFinite(x.d) && x.at
        ? // prefer precomputed distance to pin when both are relative to same pin — use pairwise approx
          Math.hypot((x.at[0] - at[0]) * 111.32 * Math.cos(at[1] * Math.PI / 180), (x.at[1] - at[1]) * 111.32)
        : Infinity;
      if (d <= maxKm && (!best || d < best.d)) best = { ...x, d };
    }
    return best;
  };

  const outSS = substations.map(s => {
    if (Number.isFinite(s.voltage_kv) && s.voltage_kv > 0) {
      return { ...s, voltage_inferred: false, voltage_step: s.step || 'snapshot', discomCheck: false };
    }
    const fromLine = nearestTagged(s.at, taggedLines);
    const fromSS = nearestTagged(s.at, taggedSS.filter(x => x.id !== s.id));
    const donor = fromLine && fromSS ? (fromLine.d <= fromSS.d ? fromLine : fromSS) : (fromLine || fromSS);
    if (donor) {
      return {
        ...s,
        voltage_kv: donor.voltage_kv,
        voltages_kv: donor.voltages_kv || [donor.voltage_kv],
        voltage_inferred: true,
        voltage_step: 'estimate',
        voltage_source: `Inferred from nearby ${donor.kind || 'asset'} ${donor.name || donor.id || ''} @ ${donor.d?.toFixed?.(2) ?? '?'} km`,
        discomCheck: true,
        step: s.step || 'estimate',
      };
    }
    return {
      ...s,
      voltage_kv: DEFAULT_KV.substation,
      voltage_inferred: true,
      voltage_step: 'estimate',
      voltage_source: 'No tagged neighbour — DISCOM feasibility letter required',
      discomCheck: true,
      step: 'estimate',
    };
  });

  const outLines = lines.map(l => {
    if (Number.isFinite(l.voltage_kv) && l.voltage_kv > 0) {
      return { ...l, voltage_inferred: false, voltage_step: l.step || 'snapshot', discomCheck: false };
    }
    const fromLine = nearestTagged(l.at, taggedLines.filter(x => x.id !== l.id));
    const fromSS = nearestTagged(l.at, taggedSS);
    const donor = fromLine && fromSS ? (fromLine.d <= fromSS.d ? fromLine : fromSS) : (fromLine || fromSS);
    if (donor) {
      return {
        ...l,
        voltage_kv: donor.voltage_kv,
        voltages_kv: donor.voltages_kv || [donor.voltage_kv],
        voltage_inferred: true,
        voltage_step: 'estimate',
        voltage_source: `Inferred from nearby ${donor.kind || 'asset'}`,
        discomCheck: true,
        step: l.step || 'estimate',
      };
    }
    return {
      ...l,
      voltage_inferred: true,
      voltage_step: 'estimate',
      voltage_source: 'Untagged line — DISCOM check required',
      discomCheck: true,
      step: 'estimate',
    };
  });

  return { substations: outSS, lines: outLines };
}

export const GATI_SHAKTI_PLACEHOLDER = {
  enabled: false,
  layers: [],
  note: 'Gati Shakti / PM GatiShakti National Master Plan layers not connected. Placeholder only.',
  source: 'https://pmgatishakti.gov.in/',
  step: 'missing',
};
