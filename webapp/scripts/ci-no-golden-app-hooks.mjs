import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src');
const BANNED = [/golden_replay/i, /__cbg_golden/i, /applyGoldenReplay/i, /golden_live_bag/i];
const hits = [];

function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p);
    else if (ent.name.endsWith('.js')) {
      const text = fs.readFileSync(p, 'utf8');
      for (const re of BANNED) {
        if (re.test(text)) hits.push(`${path.relative(SRC, p)}: ${re}`);
      }
    }
  }
}

walk(SRC);
if (hits.length) {
  console.error('Golden test hooks forbidden in src/:', hits.join('\n'));
  process.exit(1);
}
console.log('OK: no golden replay hooks in src/');