// HTTPS fetch for gisviewer.apiic.in only, with the pinned GoDaddy chain.
// Never disables TLS globally. On failure, callers fall back to a dated snapshot.
import https from 'node:https';
import tls from 'node:tls';
import { UA } from './util.js';
import APIIC_CA from './apiic-ca.js';

const CA = [...tls.rootCertificates, APIIC_CA];
const HOST = 'gisviewer.apiic.in';

export function isApiicHost(url) {
  try { return new URL(url).hostname === HOST; } catch { return false; }
}

/** Optional test hook so industry-pipelines can stub WFS without mocking TLS. */
let testFetch = null;
export function setApiicTestFetch(fn) { testFetch = fn; }

/** @returns {Promise<{ ok: boolean, status: number, text: string }>} */
export async function fetchApiic(url, { timeoutMs = 15000, signal } = {}) {
  if (!isApiicHost(url)) throw new Error('fetchApiic is only for gisviewer.apiic.in');
  if (testFetch) {
    const r = await testFetch(url, { signal, headers: { accept: 'application/json', 'user-agent': UA } });
    return { ok: r.ok, status: r.status, text: await r.text() };
  }
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method: 'GET',
      servername: HOST,
      ca: CA,
      timeout: timeoutMs,
      headers: { accept: 'application/json', 'user-agent': UA },
      signal,
    }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => { body += c; });
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode || 0, text: body }));
    });
    req.on('timeout', () => req.destroy(new Error('APIIC timed out')));
    req.on('error', reject);
    req.end();
  });
}

export async function fetchApiicJson(url, opts) {
  const r = await fetchApiic(url, opts);
  if (!r.ok) throw new Error(`HTTP ${r.status} from ${HOST}`);
  try { return JSON.parse(r.text); } catch { throw new Error(`Non-JSON reply from ${HOST}`); }
}
