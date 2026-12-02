import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Builds worker/dashboard.js, the single file the owner pastes into the
// Cloudflare dashboard. Uses the project's pinned Wrangler bundler; dashboard
// paste deployments need all shared validation code in one module with only
// the default handler export.
//
//   node scripts/build-worker.mjs           rewrite worker/dashboard.js
//   node scripts/build-worker.mjs --check   fail if the committed file is stale
//
// --check is what CI runs: a pull request that changes Worker code without
// rebuilding the mirror would otherwise merge, and the owner would paste an
// old Worker while the site expects the new one.

const TARGET = 'worker/dashboard.js'
const check = process.argv.includes('--check')
const outdir = resolve('.wrangler/dashboard')

execFileSync(process.execPath, [
  'node_modules/wrangler/bin/wrangler.js', 'deploy', '--dry-run',
  '--config', 'worker/wrangler.toml', '--outdir', outdir,
], { stdio: check ? ['ignore', 'ignore', 'inherit'] : 'inherit' })

const built = normalize(readFileSync(resolve(outdir, 'entry.js'), 'utf8'))

if (!check) {
  writeFileSync(TARGET, built)
  process.exit(0)
}

const committed = existsSync(TARGET) ? readFileSync(TARGET, 'utf8') : ''
if (committed === built) {
  console.log(`${TARGET} matches the Worker source.`)
  process.exit(0)
}
const at = firstDifference(committed, built)
console.error([
  '',
  `${TARGET} is out of date with the Worker source.`,
  `First difference at line ${at.line}:`,
  `  committed: ${at.committed}`,
  `  built:     ${at.built}`,
  '',
  'Run `npm run worker:build` and commit worker/dashboard.js.',
  'The owner pastes this file into Cloudflare, so a stale copy ships an old Worker.',
  '',
].join('\n'))
process.exit(1)

// Wrangler names each bundled module after its path relative to worker/. From a
// git worktree or a linked node_modules that path gains extra "../" segments,
// which would make the same source look different. Comments only; no code.
function normalize(text) {
  return text
    .replace(/\n\/\/# sourceMappingURL=.*\n?$/, '\n')
    .replace(/^\/\/ (?:\.\.\/)+node_modules\//gm, '// ../node_modules/')
}

function firstDifference(a, b) {
  const left = a.split('\n'), right = b.split('\n')
  let i = 0
  while (i < left.length && i < right.length && left[i] === right[i]) i++
  const show = line => line === undefined ? '(end of file)' : JSON.stringify(line.slice(0, 120))
  return { line: i + 1, committed: show(left[i]), built: show(right[i]) }
}
