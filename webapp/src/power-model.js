/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
// screening-7.0 power: demand (power-load.js), connection alternatives and utility confirmation stay separate.
// Map proximity never establishes feeder spare capacity, connection rights or sanction.
import { CONNECTION_COSTS as K, requiredVoltage, HT_TARIFFS, DEVELOPMENT_CHARGES, SECURITY_DEPOSIT } from './config/utility-rules.js';
const clamp = (v, l = 0, h = 1) => Math.max(l, Math.min(h, v));
const stateName = s => /telangana/i.test(s || '') ? 'Telangana' : /andhra/i.test(s || '') ? 'Andhra Pradesh' : '';
export function taggedVoltages(x) { return [...new Set([...(x.voltages_kv || []), x.voltage_kv, ...String(x.voltage || '').split(/[;/]/).map(v => Number(v) / 1000)].filter(v => Number.isFinite(v) && v > 0))]; }
function assetState(x) { return stateName(x.state) || (/APCPDCL|APSPDCL|APEPDCL|APTRANSCO|APIIC/i.test(x.operator || x.source || '') ? 'Andhra Pradesh' : /TG[NPS]|TS[NPS]|TGTRANSCO/i.test(x.operator || '') ? 'Telangana' : ''); }
const governmentSource = x => /APIIC|government|TGRAC|DISCOM|TRANSCO/i.test(x.source || x.operator || '') && !/openstreetmap/i.test(x.source || '');
function sourceAgeYears(x, now) { const t = Date.parse(x.sourceDate || ''); return Number.isFinite(t) ? Math.max(0, (now - t) / 31557600000) : null; }
export function evidenceQuality(x, now = Date.now()) {
  const age = sourceAgeYears(x, now), base = governmentSource(x) ? 0.8 : x.kind === 'substation' ? 0.65 : 0.7;
  return { value: clamp(base - (age != null && age > K.sourceAgeYearsStale ? 0.1 : 0)), label: governmentSource(x) ? 'Government utility GIS, voltage tagged' : 'OpenStreetMap, voltage tagged', ageYears: age };
}

/**
 * Model 9.0: plant needs 1,950 kVA → 33 kV supply.
 * Assets tagged ≥33 kV (incl. 33/11, 132, 220, 400) offer a 33 kV connection for optioning.
 * Pure 11 kV stays eligible for verified DISCOM conditional-feeder rules.
 * Unknown-voltage features never score as a neutral midpoint.
 */
export function powerCandidates(live = {}, now = Date.now()) {
  const state = stateName(live.place?.state);
  const catalog = (live.substationsCatalog || []).map(x => ({
    ...x,
    kind: 'substation',
    d: x.d ?? x.straightKm ?? x.roadKm,
    voltage_kv: x.voltageKv ?? x.voltage_kv,
    voltages_kv: x.voltages_kv || (x.voltageKv != null ? [x.voltageKv] : []),
    source: x.source || 'substations_ap_tg',
  }));
  const rows = [
    ...catalog,
    ...(live.osm?.lines || []),
    ...(live.osm?.substations || []).filter(x => x.kind === 'substation'),
  ];
  const eligible = [], crossBorder = [], unknownVoltage = [], excluded = [];
  for (const x of rows) {
    if (!Number.isFinite(x.d) || x.d < 0) continue;
    const volts = taggedVoltages(x);
    const isSub = x.kind === 'substation' || x.assetType === 'substation' || !!x.voltageKv;
    const isLine = x.kind === 'line' || x.kind === 'minor_line' || x.kind === 'cable';
    const has11 = volts.includes(11);
    // Substations: ≥33 kV counts as a 33 kV connection lead. Lines: only explicit 11/33 (not 132/400 towers).
    const has33plus = isSub ? volts.some(v => v >= 33) : volts.includes(33);
    const offered = [...new Set([...(has11 ? [11] : []), ...(has33plus || volts.includes(33) ? [33] : [])])];
    const st = assetState(x);
    const r = {
      ...x, voltages_kv: volts, offeredKv: offered,
      connectionVoltageKv: offered.includes(33) ? 33 : (offered[0] ?? null),
      assetState: st,
      assetType: isSub || !isLine ? 'substation' : 'line',
      jurisdiction: state && st ? (state === st ? 'same-state' : 'cross-border') : 'unverified',
      evidence: evidenceQuality(x, now),
      roadKm: x.roadKm ?? (Number.isFinite(x.d) ? x.d * K.routeFactor : null),
      eligible33: has33plus,
    };
    if (!offered.length) {
      (volts.length ? excluded : unknownVoltage).push({
        ...r,
        reason: volts.length
          ? `Only ${volts.join('/')} kV tagged; not an 11/33 kV distribution connection`
          : 'Voltage not tagged / unknown voltage',
      });
      continue;
    }
    if (r.jurisdiction === 'cross-border') {
      crossBorder.push({ ...r, reason: `${st} asset; plant is in ${state}. Separate DISCOM jurisdiction` });
      continue;
    }
    eligible.push(r);
  }
  const order = (a, b) => ((b.eligible33 ? 1 : 0) - (a.eligible33 ? 1 : 0)) || ((a.roadKm ?? a.d) - (b.roadKm ?? b.d));
  return {
    state,
    eligible: eligible.sort(order),
    crossBorder: crossBorder.sort(order),
    unknownVoltage: unknownVoltage.sort(order),
    excluded: excluded.sort(order),
  };
}

const triple = (a, f) => a.map(f);
export function connectionScenario(c, kv, kva, { method = 'overhead', state = '' } = {}) {
  const k = K[kv], route = Math.max(0.1, c.d * K.routeFactor), rate = method === 'underground' ? k.undergroundLakhKm : k.overheadLakhKm;
  const terminal = c.assetType === 'substation' ? k.substationBayLakh : k.lineTapLakh;
  const dev = DEVELOPMENT_CHARGES[state], devLakh = dev ? dev[kv] * kva * (1 + dev.gstPct / 100) / 1e5 : null;
  const securityLakh = dev ? SECURITY_DEPOSIT.perKvaPerShift * SECURITY_DEPOSIT.shifts * kva / 1e5 : null;
  const consumer = k.consumerFixedLakh + kva * k.consumerPerKvaLakh, deposit = dev ? [devLakh + securityLakh, devLakh + securityLakh, devLakh + securityLakh] : K.depositPerKvaInr.map(v => v * kva / 1e5);
  const crossings = Math.ceil(route * K.crossingsPerKm), crossingLakh = crossings * k.crossingLakh;
  const [line, lineLow, lineHigh] = triple(rate, v => route * v);
  const base = line + terminal[0] + consumer + deposit[0] + crossingLakh;
  const low = lineLow + terminal[1] + consumer * 0.8 + deposit[1] + crossingLakh * 0.5;
  const high = lineHigh + terminal[2] + consumer * 1.3 + deposit[2] + crossingLakh * 2 + k.reinforcementLakh[2];
  const months = k.leadMonths.map(m => m + (method === 'underground' ? K.undergroundExtraMonths : 0) + (c.assetType === 'substation' ? 2 : 0));
  return {
    id: `${c.id || c.name}:${kv}:${method}`, candidateId: c.id || c.name, name: c.name || c.kind || 'Mapped utility', assetType: c.assetType, kv, method, straightKm: c.d, routeKm: route,
    lineLakhKm: rate[0], lineLakh: line, terminalLakh: terminal[0], consumerLakh: consumer, depositLakh: deposit[0], developmentLakh: devLakh, securityDepositLakh: securityLakh, chargesSource: dev ? { name: dev.source, url: dev.url } : null, crossings, crossingLakh, reinforcementLakh: k.reinforcementLakh,
    capitalLakh: base, lowLakh: low, highLakh: high, leadMonths: months, jurisdiction: c.jurisdiction, evidence: c.evidence, sourceUrl: c.sourceUrl || null, sourceDate: c.sourceDate || null,
    fixedLakh: terminal[0] + consumer + deposit[0] + crossingLakh,
  };
}

// Compare voltages and route methods per eligible candidate; apply only verified supply-voltage rules.
export function connectionOptions(candidates, kva, state) {
  const rule = requiredVoltage(state, kva), rows = [], notes = [];
  for (const c of candidates.eligible.slice(0, 6)) {
    const allowed = rule ? [rule.kv, ...rule.alternatives.filter(v => !rule.altAsset || c.assetType === rule.altAsset)] : c.offeredKv;
    const kvs = c.offeredKv.filter(v => allowed.includes(v));
    if (rule && !kvs.length) { notes.push({ name: c.name || 'Mapped utility', d: c.d, reason: `Verified rule gives ${rule.kv} kV${rule.alternatives.length ? ` (or ${rule.alternatives.join('/')} kV conditionally)` : ''} at ${Math.round(kva)} kVA; asset tags ${c.offeredKv.join('/')} kV${rule.altAsset && c.assetType !== rule.altAsset ? ` and a ${c.assetType} cannot supply an exclusive feeder` : ''}` }); continue; }
    for (const kv of kvs) for (const method of ['overhead', 'underground']) rows.push({ ...connectionScenario(c, kv, kva, { method, state }), primary: !rule || kv === rule.kv,
      voltageBasis: rule ? (kv === rule.kv ? `${kv} kV prescribed for ${Math.round(kva)} kVA by ${rule.rule.source}` : `Conditional alternative: ${rule.note}`) : c.offeredKv.length > 1 ? 'Asset lists 11 and 33 kV; applicable voltage unconfirmed, both compared' : `Asset tagged ${kv} kV; DISCOM voltage rule unverified` });
  }
  const overhead = rows.filter(r => r.method === 'overhead').sort((a, b) => (b.primary - a.primary) || a.capitalLakh - b.capitalLakh || b.evidence.value - a.evidence.value);
  const selected = overhead[0] || null;
  for (const r of rows) r.selected = r === selected;
  for (const r of rows) if (!r.selected) r.why = r.method === 'underground' ? 'Underground alternative; higher cable cost, used where overhead route rights are unavailable' : !r.primary ? 'Conditional voltage; kept for comparison, needs DISCOM agreement' : `₹${Math.round(r.capitalLakh - (selected?.capitalLakh || 0))} lakh more than the selected planning scenario`;
  if (selected) selected.why = (rule ? `Prescribed ${selected.kv} kV; lowest planning capital among overhead scenarios` : 'Lowest planning capital among eligible overhead scenarios; voltage remains unconfirmed until DISCOM feasibility');
  return { rule: rule ? { kv: rule.kv, alternatives: rule.alternatives, note: rule.note, source: rule.rule.source, url: rule.rule.url } : null, rows, selected, ruleExclusions: notes };
}

export function tariffFor(state, kv) {
  const t = HT_TARIFFS[state];
  if (!t) return null;
  const meta = {
    category: t.category, url: t.url, effective: t.effective, order: t.order, excluded: t.excluded, state,
    verified: t.verified === true, status: t.status || (t.verified ? 'verified' : 'unverified'),
    billingDemandFloorShare: t.billingDemandFloorShare ?? 0.8, reference: t.reference || null,
  };
  const row = t.byKv?.[kv] || t.byKv?.[11];
  if (!row) {
    // Demand-only fallback when energy schedule is missing.
    if (t.demandVerified || Number.isFinite(Object.values(t.byKv || {})[0]?.demand)) {
      const demand = Object.values(t.byKv || {})[0]?.demand ?? null;
      return { ...meta, partial: true, energy: null, demand, unit: 'kVAh' };
    }
    return null;
  }
  return {
    ...row, ...meta,
    kv: t.byKv?.[kv] ? kv : 11,
    partial: row.energyStatus === 'unverified' || t.verified !== true,
    energyStatus: row.energyStatus || meta.status,
  };
}

export function assessPower(I, { option = null, options = null, candidates = {}, industry = null, catalogLead = null } = {}) {
  const route = Math.max(0, I.connectionKm || catalogLead?.roadKm || 0);
  const capitalLakh = route * (I.lineLakhKm || 0) + (I.powerFixedLakh || 0);
  const burden = capitalLakh / Math.max(1, (I.plantCapexCr || 0) * 100);
  const access = 1 / (1 + route / 5), affordability = clamp(1 - burden / 0.15);
  const evidence = I.powerConfirmed ? 1 : option ? option.evidence.value : (catalogLead ? 0.7 : 0);
  const factors = [
    { label: 'Connection route', weight: 40, value: access, basis: '1 / (1 + road km / 5); road = straight × 1.35 until surveyed.' },
    { label: 'Connection capital burden', weight: 35, value: affordability, basis: '1 − (km × ₹/km + bay) / (15% of EPC), bounded 0–1. Line ₹/km and bay are unverified until DISCOM estimate.' },
    { label: 'Connection evidence', weight: 25, value: evidence, basis: I.powerConfirmed ? 'User-confirmed DISCOM feasibility; keep sanction and quotation.' : option || catalogLead ? 'Mapped ≥33 kV substation lead; feeder headroom and sanction unconfirmed.' : 'No eligible ≥33 kV substation within 15 km road.' },
  ];
  const leadKm = catalogLead?.roadKm ?? option?.routeKm ?? (option?.straightKm != null ? option.straightKm * K.routeFactor : null);
  const has33 = !!(catalogLead || (option && (option.kv >= 33 || candidates.eligible?.some(e => e.eligible33 && e.name === option.name))));
  const onlyUnknown = !catalogLead && !option && (candidates.unknownVoltage?.length > 0) && !(candidates.eligible?.length > 0);
  const tooFar = Number.isFinite(leadKm) && leadKm > 15 && !I.powerConfirmed;
  // Mapped option with known voltage within reach keeps status mapped (legacy tests + economics).
  // "Power unknown" when nothing usable, only unknown-voltage sites, or ≥33 kV road lead >15 km without confirmation.
  const unknown = I.powerConfirmed ? false
    : (onlyUnknown || (!option && !catalogLead) || (tooFar && !has33 && !option) || (tooFar && catalogLead && !option));
  // If we have a mapped option (even 11 kV) within planning distance, score it — Site score still prefers ≥33 via powerFactors85.
  const unresolved = onlyUnknown || (!option && !catalogLead && !I.powerConfirmed);
  const markUnknown = unresolved || (tooFar && !option && !I.powerConfirmed);
  const value = markUnknown ? null : Math.min(I.powerConfirmed ? 0.95 : 0.8, factors.reduce((s, f) => s + f.value * f.weight / 100, 0));
  // Mapped connection option (OSM / utility GIS) wins over the static catalog lead for scoring distance.
  const lead = option
    ? { name: option.name, d: option.straightKm, straightKm: option.straightKm, voltageKv: option.kv, sourceUrl: option.sourceUrl, sourceDate: option.sourceDate, jurisdiction: option.jurisdiction, kind: option.assetType, source: option.name }
    : catalogLead
      ? { name: catalogLead.name, d: catalogLead.roadKm, straightKm: catalogLead.straightKm, voltageKv: catalogLead.voltageKv, sourceUrl: null, sourceDate: null, jurisdiction: 'unverified', kind: 'substation', source: catalogLead.source }
      : null;
  return {
    value: markUnknown ? null : value,
    low: markUnknown ? 0 : clamp(value - 0.2),
    high: markUnknown ? 1 : clamp(value + 0.15),
    status: markUnknown ? 'unknown' : I.powerConfirmed ? 'confirmed' : 'mapped',
    label: markUnknown ? 'Power unknown' : null,
    confidence: markUnknown ? 'Unresolved' : I.powerConfirmed ? 'User confirmed' : 'Mapped lead only',
    factors: markUnknown ? [{ label: 'Power unknown', weight: 100, value: null, known: false, basis: onlyUnknown ? 'Only unknown-voltage substations nearby.' : tooFar ? `Nearest ≥33 kV substation is ${(leadKm || 0).toFixed(1)} km by road (>15 km).` : 'Nothing found within 15 km road, or voltage unresolved.' }] : factors,
    capitalLakh, routeKm: route, lead, option, options, catalogLead,
    industry: industry ? { name: industry.name, d: industry.d } : null,
    crossBorder: (candidates.crossBorder || []).slice(0, 6).map(x => ({ name: x.name || 'Mapped utility', d: x.d, voltageKv: x.connectionVoltageKv, state: x.assetState, sourceUrl: x.sourceUrl || null, reason: x.reason })),
    excluded: [...(candidates.excluded || []), ...(candidates.unknownVoltage || [])].slice(0, 8).map(x => ({ name: x.name || x.kind || 'Mapped asset', d: x.d, reason: x.reason })),
    candidateCount: candidates.eligible?.length || 0, unknownVoltageCount: candidates.unknownVoltage?.length || 0,
    blockStrong: markUnknown,
    note: markUnknown
      ? 'Power unknown: score shown as a min–max range (never a neutral 50). Strong verdict blocked until a ≥33 kV lead within 15 km road is mapped or a DISCOM letter confirms supply.'
      : 'Mapped access and connection cost (km × ₹/km + bay, unverified) are scored; feeder spare capacity is not inferred.',
  };
}
