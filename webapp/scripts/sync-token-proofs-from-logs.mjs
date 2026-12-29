/**
 * Recover per-token token-proof.json from /tmp/ob-clean-<token>.log when parallel
 * workers used legacy shared .bitmap-progress.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COVERAGE_SOURCE } from './lib/aptg-coverage.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const STREAM_ROOT = path.join(WEB, '.open-buildings-counts-stream');
const TOKEN_PROOF = 'token-proof.json';
const LOG = (token) => `/tmp/ob-clean-${token}.log`;

const DONE_RE = /^\s*(\S+): done rows=(\d+) kept=(\d+) bytes=(\d+)\/(\d+) match=(true|false)/;

export function syncTokenProofsFromLogs({ requiredCount, coverage, tokens = ['3a3', '3a5', '3bb', '3bd'] } = {}) {
  const written = [];
  for (const token of tokens) {
    const logPath = LOG(token);
    if (!fs.existsSync(logPath)) continue;
    const text = fs.readFileSync(logPath, 'utf8');
    let matchLine = null;
    for (const line of text.split('\n')) {
      const m = line.match(DONE_RE);
      if (m && m[1] === token) matchLine = m;
    }
    if (!matchLine) continue;
    const [, , rowsRead, kept, readB, lenB, matchStr] = matchLine;
    const contentLength = Number(lenB);
    const compressedBytesRead = Number(readB);
    const byteMatch = matchStr === 'true' && compressedBytesRead === contentLength;
    const proof = {
      mode: 'recovered-from-log',
      finishedAt: new Date().toISOString(),
      streamDir: path.join(STREAM_ROOT, token),
      rowsRead: Number(rowsRead),
      kept: Number(kept),
      compressedBytesRead,
      contentLength,
      byteMatch,
      requiredTileCount: requiredCount,
      coverageBBox: coverage?.bbox ?? null,
      coverageSource: COVERAGE_SOURCE,
      logPath,
    };
    const dest = path.join(STREAM_ROOT, token, TOKEN_PROOF);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const tmp = `${dest}.tmp.sync`;
    fs.writeFileSync(tmp, JSON.stringify(proof, null, 2));
    fs.renameSync(tmp, dest);
    written.push(token);
  }
  return written;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { loadAptgPolygon } = await import('./lib/aptg-coverage.mjs');
  const coverage = loadAptgPolygon(2);
  const { tilesForBuildCoverage } = await import('./lib/aptg-coverage.mjs');
  const requiredCount = tilesForBuildCoverage(coverage).length;
  console.log(JSON.stringify({ written: syncTokenProofsFromLogs({ requiredCount, coverage }) }, null, 2));
}