import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Builds worker/dashboard.js, the single file the owner pastes into the
// Cloudflare dashboard. Uses the project's pinned Wrangler bundler; dashboard
// paste deployments need all shared validation code in one module with only
// the default handler export.
//
//   node scripts/build-worker.mjs           rewrite worker/dashboard.js and worker/build.json
//   node scripts/build-worker.mjs --check   fail if either committed file is stale
//
// --check is what CI runs: a pull request that changes Worker code without
// rebuilding the mirror would otherwise merge, and the owner would paste an
// old Worker while the site expects the new one.
//
// The bundle carries a build stamp: a hash of the bundle itself, computed with
// the placeholder from worker/src/build-id.ts still in place, then written over
// it. GET /api/health reports the stamp, and worker/build.json gives the site
// the stamp it expects, so the internal tools can tell when the pasted Worker
// is not the one this site was built for.

const TARGET = 'worker/dashboard.js'
const STAMP = 'worker/build.json'
const PLACEHOLDER = '__WORKER_BUILD__'
const check = process.argv.includes('--check')
const outdir = resolve('.wrangler/dashboard')

execFileSync(process.execPath, [
  'node_modules/wrangler/bin/wrangler.js', 'deploy', '--dry-run',
  '--config', 'worker/wrangler.toml', '--outdir', outdir,
], { stdio: check ? ['ignore', 'ignore', 'inherit'] : 'inherit' })

const unstamped = normalize(readFileSync(resolve(outdir, 'entry.js'), 'utf8'))
const uses = unstamped.split(`"${PLACEHOLDER}"`).length - 1
if (uses !== 1) {
  console.error(`Expected the build placeholder exactly once in the bundle, found ${uses}. See worker/src/build-id.ts.`)
  process.exit(1)
}
// Hash the code only: Wrangler's "// ../path/to/module.ts" comments change when
// code moves between files, and moving code must not ask anyone for a paste.
const build = createHash('sha256').update(unstamped.replace(/^\/\/ [^\n]*\n/gm, '')).digest('hex').slice(0, 12)
const built = unstamped.replace(`"${PLACEHOLDER}"`, JSON.stringify(build))
const stamp = JSON.stringify({ build }, null, 2) + '\n'

if (!check) {
  writeFileSync(TARGET, built)
  writeFileSync(STAMP, stamp)
  console.log(`Worker build ${build}`)
  process.exit(0)
}

const committed = existsSync(TARGET) ? readFileSync(TARGET, 'utf8') : ''
const committedStamp = existsSync(STAMP) ? readFileSync(STAMP, 'utf8') : ''
if (committed === built && committedStamp === stamp) {
  console.log(`${TARGET} and ${STAMP} match the Worker source (build ${build}).`)
  process.exit(0)
}
if (committed === built) {
  console.error(`\n${STAMP} does not match the bundle's build stamp ${build}.\nRun \`npm run worker:build\` and commit both files.\n`)
  process.exit(1)
}
const at = firstDifference(committed, built)
console.error([
  '',
  `${TARGET} is out of date with the Worker source.`,
  `First difference at line ${at.line}:`,
  `  committed: ${at.committed}`,
  `  built:     ${at.built}`,
  '',
  'Run `npm run worker:build` and commit worker/dashboard.js and worker/build.json.',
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
