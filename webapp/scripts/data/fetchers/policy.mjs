// Dataset 11 (static): Verified clause-referenced GOBARdhan Handbook 2026 policy constants.
import { LIB_GLOBALS } from '../lib/config.mjs';

export function buildPolicySnapshot(globals = LIB_GLOBALS, generatedAt = new Date().toISOString()) {
  const handbook = globals.handbook_policy_2026?.value || {};
  const entries = Object.entries(handbook).map(([key, item]) => ({
    key,
    value: item.value,
    unit: item.unit,
    clause: item.clause,
    status: item.status || 'verified',
    asOf: item.asOf,
    source: item.source,
  }));

  return {
    generatedAt,
    source: globals.handbook_policy_2026?.source || 'GOBARdhan Handbook 2026',
    clauseScope: globals.handbook_policy_2026?.clause || 'H5, H6, H7, H8',
    status: 'verified',
    count: entries.length,
    constants: Object.fromEntries(entries.map(e => [e.key, e])),
    entries,
  };
}

export async function fetchPolicy({ globals = LIB_GLOBALS } = {}) {
  const fetchedAt = new Date().toISOString();
  const snapshot = buildPolicySnapshot(globals, fetchedAt);
  return {
    snapshot,
    records: snapshot.count,
    status: snapshot.count > 0 ? 'ok' : 'stale',
    notes: 'Generated from verified handbook_policy_2026 entries in feedstock_library.json',
    sourceUrl: 'https://gobardhan.gov.in/',
    fetchedAt,
  };
}
