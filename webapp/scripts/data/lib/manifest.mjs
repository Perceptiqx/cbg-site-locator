// Manifest schema validation and persistence (preserves legacy built/counts fields).
import fs from 'node:fs';
import { MANIFEST_PATH, DATASETS } from './config.mjs';
import { readJsonIfExists, writeSnapshotAtomic, sha256 } from './io.mjs';

export const REQUIRED_MANIFEST_FIELDS = ['dataset', 'sourceUrl', 'licence', 'fetchedAt', 'records', 'checksum', 'status'];
export const VALID_MANIFEST_STATUSES = ['ok', 'partial', 'stale'];

export function validateManifestEntry(entry) {
  const errors = [];
  if (!entry || typeof entry !== 'object') return ['Entry must be an object'];
  for (const field of REQUIRED_MANIFEST_FIELDS) {
    if (entry[field] == null || entry[field] === '') errors.push(`Missing field: ${field}`);
  }
  if (typeof entry.dataset !== 'string' || !entry.dataset) errors.push('dataset must be a non-empty string');
  if (typeof entry.sourceUrl !== 'string' || !/^https?:\/\//.test(entry.sourceUrl)) errors.push('sourceUrl must be an HTTP(S) URL');
  if (typeof entry.fetchedAt !== 'string' || !Number.isFinite(Date.parse(entry.fetchedAt))) errors.push('fetchedAt must be a valid ISO timestamp');
  if (typeof entry.records !== 'number' || !Number.isInteger(entry.records) || entry.records < 0) errors.push('records must be a non-negative integer');
  if (typeof entry.checksum !== 'string' || !/^[0-9a-f]{16,64}$/i.test(entry.checksum)) errors.push('checksum must be a hex hash');
  if (!VALID_MANIFEST_STATUSES.includes(entry.status)) errors.push(`status must be one of ${VALID_MANIFEST_STATUSES.join(', ')}`);
  return errors;
}

export function validateManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object') return { ok: false, errors: ['Manifest must be an object'] };
  const datasets = manifest.datasets && typeof manifest.datasets === 'object' ? Object.values(manifest.datasets) : [];
  if (!datasets.length) errors.push('Manifest contains no datasets');
  for (const entry of datasets) {
    for (const err of validateManifestEntry(entry)) errors.push(`${entry?.dataset || 'unknown'}: ${err}`);
  }
  return { ok: errors.length === 0, errors };
}

export function buildManifestEntry({ dataset, sourceUrl, licence, fetchedAt = new Date().toISOString(), records = 0, checksum, payload, status = 'ok', cadence, storage, path: relPath, notes, tiles }) {
  const meta = DATASETS[dataset] || {};
  const entry = {
    dataset,
    sourceUrl: sourceUrl || meta.sourceUrl || '',
    licence: licence || meta.licence || '',
    fetchedAt,
    records: Number.isInteger(records) ? records : Math.max(0, Math.round(Number(records) || 0)),
    checksum: checksum || sha256(payload ?? `${dataset}:${records}:${fetchedAt}`),
    status: VALID_MANIFEST_STATUSES.includes(status) ? status : 'partial',
    cadence: cadence || meta.cadence || 'monthly',
    storage: storage || meta.storage || 'snapshot',
    path: relPath || meta.path || '',
    ...(tiles != null ? { tiles } : {}),
    ...(notes ? { notes } : {}),
  };
  const errs = validateManifestEntry(entry);
  if (errs.length) throw new Error(`Invalid manifest entry for ${dataset}: ${errs.join('; ')}`);
  return entry;
}

export function loadManifest(manifestPath = MANIFEST_PATH) {
  const cur = readJsonIfExists(manifestPath) || {};
  return {
    built: cur.built || null,
    updatedAt: cur.updatedAt || null,
    counts: cur.counts && typeof cur.counts === 'object' ? cur.counts : {},
    datasets: cur.datasets && typeof cur.datasets === 'object' ? cur.datasets : {},
  };
}

export function saveManifest(manifest, manifestPath = MANIFEST_PATH) {
  const check = validateManifest(manifest);
  if (!check.ok) throw new Error(`Manifest validation failed: ${check.errors.join('; ')}`);
  const out = {
    built: manifest.built || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    counts: manifest.counts || {},
    datasets: manifest.datasets,
  };
  writeSnapshotAtomic(manifestPath, out);
  return out;
}

export function upsertManifestDataset(manifest, entry) {
  const next = {
    ...manifest,
    updatedAt: new Date().toISOString(),
    datasets: { ...(manifest.datasets || {}), [entry.dataset]: entry },
  };
  const check = validateManifest(next);
  if (!check.ok) throw new Error(`Manifest validation failed: ${check.errors.join('; ')}`);
  return next;
}
