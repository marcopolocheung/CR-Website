import { readFileSync } from 'node:fs'

// Is the live Worker the one this checkout expects?
//
//   npm run worker:live                    ask the production Worker
//   npm run worker:live -- https://host    ask another Worker
//
// Read-only: one GET to the public /api/health. Exit 0 when the builds match,
// 1 when the live Worker needs worker/dashboard.js pasted, 2 when it could not
// be reached.

const DEFAULT = 'https://chinarose-schedule-api.crbrucecheung.workers.dev'
const base = (process.argv[2] || process.env.NEXT_PUBLIC_SCHEDULE_API || DEFAULT).replace(/\/+$/, '')
const expected = JSON.parse(readFileSync('worker/build.json', 'utf8')).build

let body
try {
  const response = await fetch(`${base}/api/health`, { cache: 'no-store', signal: AbortSignal.timeout(10000) })
  body = await response.json()
  if (!response.ok || body?.ok !== true) throw new Error(`HTTP ${response.status}`)
} catch (error) {
  console.error(`Could not read ${base}/api/health: ${error.message}`)
  process.exit(2)
}

console.log(`This checkout expects Worker build ${expected}`)
if (body.build === expected) {
  console.log(`${base} runs build ${body.build}. They match.`)
  process.exit(0)
}
console.log(body.build
  ? `${base} runs build ${body.build}. Paste worker/dashboard.js from this checkout to update it.`
  : `${base} runs an older Worker with no build stamp. Paste worker/dashboard.js from this checkout to update it.`)
process.exit(1)
