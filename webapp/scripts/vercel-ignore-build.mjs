/**
 * Vercel "ignored build step". Exit 0 = skip this deployment, exit 1 = build it.
 * Skips commits that cannot change the deployed app (tests, docs, workflows).
 * Anything uncertain builds: a missing base commit or a git error is never a reason to skip.
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const NOT_DEPLOYED = [/^webapp\/(e2e|test|docs)\//, /^webapp\/(README\.md|playwright\.config\.js|eslint\.config\.js)$/];

export function needsBuild(files) {
  if (!files.length) return true; // same commit redeployed on purpose, or an empty diff we cannot explain
  return files.some(f => f.startsWith('webapp/') && !NOT_DEPLOYED.some(re => re.test(f)));
}

function changedFiles() {
  const base = process.env.VERCEL_GIT_PREVIOUS_SHA;
  if (!base || !/^[0-9a-f]{7,40}$/i.test(base)) return null;
  try {
    return execFileSync('git', ['diff', '--name-only', '--no-relative', base, 'HEAD'], { encoding: 'utf8' })
      .split('\n').filter(Boolean);
  } catch {
    return null;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = changedFiles();
  const build = !files || needsBuild(files);
  console.log(build ? 'Build: app files changed (or no base commit to compare).' : 'Skip: no deployed file changed.');
  process.exit(build ? 1 : 0);
}
