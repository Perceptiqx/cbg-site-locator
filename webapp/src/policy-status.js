/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
/**
 * Model 9.3 — Confirmed (policy) lines with document name, date and validity.
 * Counts as Confirmed in dataConfidence. After validity end → Estimate until renewed.
 */
import { PRICE_SCHEMES, COMPRESSION_PAY, CENTRAL_AID, meta } from './config/model-config.js';

const fin = Number.isFinite;

/** Today as YYYY-MM-DD in Asia/Calcutta (policy calendar). */
export function policyToday(now = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Calcutta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function isPolicyValid(validTo, now = new Date()) {
  if (!validTo) return true;
  return policyToday(now) <= String(validTo).slice(0, 10);
}

/**
 * Published policy lines used in Money / ledger.
 * Each: id, label, valueText, document, documentDate, validTo, renews, status.
 */
export function policyLines(now = new Date()) {
  const acp = PRICE_SCHEMES.acp_gobardhan || {};
  const sync = PRICE_SCHEMES.sync_gail || {};
  const payMeta = meta('compression_pay_inr_per_kg');
  const aidMeta = meta('central_capital_assistance');
  const payValidTo = payMeta?.validTo || sync.validTo || '2027-04-30';
  const payValid = isPolicyValid(payValidTo, now);
  const acpValidTo = acp.validTo || '2036-03-31';
  const acpValid = isPolicyValid(acpValidTo, now);
  const grantValidTo = aidMeta?.validTo || null;
  const grantValid = isPolicyValid(grantValidTo, now);

  return [
    {
      id: 'acp_gobardhan',
      label: 'GOBARdhan ACP',
      valueText: `₹${acp.inrPerMmbtu?.toLocaleString?.('en-IN') || acp.inrPerMmbtu}/MMBtu`,
      document: acp.document || 'GOBARdhan CBG guidelines / handbook',
      documentDate: acp.documentDate || acp.asOf || '2026-11-30',
      validTo: acpValidTo,
      renews: null,
      status: acpValid ? 'Confirmed (policy)' : 'Estimate',
    },
    {
      id: 'gail_compression_cascade',
      label: 'GAIL synchro compression (cascade)',
      valueText: `₹${COMPRESSION_PAY?.cascade ?? 8}/kg`,
      document: payMeta?.document || 'GAIL CBG–CGD synchronisation schedule',
      documentDate: payMeta?.asOf || '2026-11-01',
      validTo: payValidTo,
      renews: payValidTo,
      status: payValid ? 'Confirmed (policy)' : 'Estimate',
    },
    {
      id: 'gail_compression_tiein',
      label: 'GAIL synchro compression (tie-in)',
      valueText: `₹${COMPRESSION_PAY?.cgd ?? COMPRESSION_PAY?.trunk ?? 2}/kg`,
      document: payMeta?.document || 'GAIL CBG–CGD synchronisation schedule',
      documentDate: payMeta?.asOf || '2026-11-01',
      validTo: payValidTo,
      renews: payValidTo,
      status: payValid ? 'Confirmed (policy)' : 'Estimate',
    },
    {
      id: 'gail_transport_slab',
      label: 'GAIL transport slab (cascade)',
      valueText: 'Published km slab (synchro period)',
      document: 'GAIL CBG–CGD synchronisation schedule',
      documentDate: payMeta?.asOf || '2026-11-01',
      validTo: payValidTo,
      renews: payValidTo,
      status: payValid ? 'Confirmed (policy)' : 'Estimate',
    },
    {
      id: 'central_grant',
      label: 'Central capital assistance formula',
      valueText: 'GOBARdhan central grant formula',
      document: aidMeta?.document || aidMeta?.source || 'GOBARdhan capital assistance guidelines',
      documentDate: aidMeta?.asOf || '2026-11-30',
      validTo: grantValidTo,
      renews: null,
      status: grantValid ? 'Confirmed (policy)' : 'Estimate',
    },
    {
      id: 'gail_scheme_price',
      label: 'GAIL scheme price (policy risk)',
      valueText: `₹${sync.inrPerMmbtu}/MMBtu`,
      document: sync.source || 'GAIL synchronisation price table',
      documentDate: sync.asOf || '2026-11-01',
      validTo: sync.validTo || '2027-04-30',
      renews: sync.validTo || '2027-04-30',
      status: 'Estimate', // scenario only — not base case
      policyRisk: true,
    },
  ];
}

/** Chip + renews note for GAIL payment lines. */
export function gailPayStatus(now = new Date()) {
  const line = policyLines(now).find(l => l.id === 'gail_compression_cascade');
  if (!line) return { status: 'Estimate', renews: null, note: '' };
  const renews = line.renews;
  const note = renews
    ? (line.status === 'Confirmed (policy)' ? `renews ${renews}` : `expired ${renews} — treat as Estimate until new circular`)
    : '';
  return { status: line.status, renews, note, document: line.document, documentDate: line.documentDate, validTo: line.validTo };
}

/**
 * Offtake data status split: pipeline share Confirmed (policy); cascade share Estimate
 * until uptake letters are on file.
 */
export function offtakePolicyStatus(A, now = new Date()) {
  const route = (A?.routes || []).find(r => r.chosen) || A?.routePlan?.chosen;
  const day = (route?.kgDayPipeline || 0) + (route?.kgDayCascade || 0);
  const pipeShare = day > 0 ? (route?.kgDayPipeline || 0) / day : (route?.mode === 'cascade' ? 0 : 1);
  const cascadeShare = 1 - pipeShare;
  const pay = gailPayStatus(now);
  return {
    pipelineShare: pipeShare,
    cascadeShare,
    pipelineStatus: pipeShare > 0 && pay.status === 'Confirmed (policy)' ? 'Confirmed (policy)' : (pipeShare > 0 ? 'Estimate' : null),
    cascadeStatus: cascadeShare > 0 ? 'Estimate' : null,
    note: cascadeShare > 0
      ? 'Cascade uptake letters not on file — cascade share stays Estimate'
      : 'Pipeline offtake on published GOBARdhan / GAIL synchro policy',
  };
}

/** True when a status counts toward dataConfidence.confirmed. */
export function countsAsConfirmed(status) {
  return status === 'Confirmed' || status === 'Confirmed (policy)';
}

export function formatRenews(renews) {
  if (!renews) return '';
  return `renews ${renews}`;
}

export { fin };
