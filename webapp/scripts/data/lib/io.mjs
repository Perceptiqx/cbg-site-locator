// Atomic file I/O, gzip tiles, checksums, bounded concurrency (<= 2) and retries.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { MAX_UPSTREAM_CONCURRENCY } from './config.mjs';

export function sha256(input) {
  const buf = typeof input === 'string' || Buffer.isBuffer(input) ? input : JSON.stringify(input);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function writeFileAtomic(filePath, data) {
  ensureDir(path.dirname(filePath));
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, filePath);
}

export function writeSnapshotAtomic(filePath, obj) {
  const payload = JSON.stringify(obj, null, 1);
  writeFileAtomic(filePath, payload);
  return sha256(payload);
}

export function readJsonIfExists(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function writeGzipTileAtomic(filePath, obj) {
  const json = JSON.stringify(obj);
  const gz = zlib.gzipSync(json);
  writeFileAtomic(filePath, gz);
  return sha256(gz);
}

export function readGzipJson(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath);
  const text = raw[0] === 0x1f && raw[1] === 0x8b ? zlib.gunzipSync(raw).toString('utf8') : raw.toString('utf8');
  return JSON.parse(text);
}

export async function withConcurrency(tasks, limit = MAX_UPSTREAM_CONCURRENCY) {
  const cap = Math.max(1, Math.min(MAX_UPSTREAM_CONCURRENCY, limit));
  const results = new Array(tasks.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(cap, tasks.length) }, async () => {
    while (cursor < tasks.length) {
      const i = cursor++;
      try {
        results[i] = { status: 'fulfilled', value: await tasks[i]() };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  }));
  return results;
}

export async function fetchWithRetry(url, opts = {}, { timeoutMs = 20000, retries = 1, fetchImpl = fetch } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const signal = opts.signal
      ? AbortSignal.any([opts.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs);
    try {
      const r = await fetchImpl(url, { ...opts, signal });
      if (!r.ok) {
        const err = new Error(`HTTP ${r.status} from ${url}`);
        err.status = r.status;
        if (r.status >= 400 && r.status < 500 && r.status !== 429) throw err;
        throw err;
      }
      return r;
    } catch (e) {
      lastErr = e;
      if (opts.signal?.aborted || (e.status >= 400 && e.status < 500 && e.status !== 429) || attempt >= retries) {
        throw e;
      }
      await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  throw lastErr;
}
