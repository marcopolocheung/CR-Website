import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { gzipSync } from 'node:zlib'

// How much JavaScript does each exported page load before anyone touches it?
//
//   npm run build && npm run bundle:check
//   node scripts/check-bundle-budget.mjs --json report.json
//
// Sums the gzipped size of every script a page's HTML loads on arrival, then
// checks it against the budget for that kind of page. Code a page loads later
// on demand (the chat, spreadsheet readers) is not counted. It also fails if a
// heavy library that should only load on demand appears in a page's first
// load. Staff open the schedule on phones, and the internal tools run on
// shared tablets, so first-load weight is felt every shift.

const OUT = 'out'
const KB = 1024

// Budgets are gzipped KB, set about 10% above the sizes measured on
// 2026-12-01 after moving SheetJS, zod and the internal dictionaries out of
// first loads. Raise one only on purpose, in the same change that needs it.
const groups = [
  { name: 'Public staff schedule', test: p => /^schedule\/[^/]+$/.test(p), budget: 220 },
  { name: 'Public site', test: p => p === '' || /^(menu|careers|schedule|locations\/[^/]+)$/.test(p), budget: 200 },
  { name: 'Internal tools', test: p => /^(internal|scheduler-demo)(\/|$)/.test(p), budget: 330 },
  { name: 'Other pages', test: () => true, budget: 290 },
]

// Libraries that must load only when a task needs them. Each marker is a
// string the library keeps in its minified code.
const onDemand = [
  { name: 'SheetJS (xlsx)', marker: 'SheetJS' },
  { name: 'ExcelJS', marker: 'ExcelJS' },
  { name: 'zod', marker: 'ZodError' },
]

if (!existsSync(OUT)) {
  console.error('No out/ folder. Run `npm run build` first.')
  process.exit(2)
}

const sizeCache = new Map()
function scriptInfo(src) {
  if (!sizeCache.has(src)) {
    const file = join(OUT, src.replace(/^\//, ''))
    const bytes = existsSync(file) ? readFileSync(file) : Buffer.alloc(0)
    const text = bytes.toString('utf8')
    sizeCache.set(src, {
      gzip: gzipSync(bytes, { level: 9 }).length,
      raw: bytes.length,
      libraries: onDemand.filter(lib => text.includes(lib.marker)).map(lib => lib.name),
    })
  }
  return sizeCache.get(src)
}

function* htmlFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) { if (entry.name !== '_next') yield* htmlFiles(path) }
    else if (entry.name.endsWith('.html')) yield path
  }
}

const pages = new Map()
for (const file of htmlFiles(OUT)) {
  // The trailing-slash mirror (menu/index.html beside menu.html) is the same page.
  const route = relative(OUT, file).replace(/\\/g, '/').replace(/(^|\/)index\.html$/, '').replace(/\.html$/, '')
  if (route === '404' || route === '_not-found' || pages.has(route)) continue
  const html = readFileSync(file, 'utf8')
  const scripts = [...new Set([...html.matchAll(/<script[^>]+src="([^"]+\.js)"/g)].map(m => m[1]).filter(src => src.includes('/_next/static/')))]
  const infos = scripts.map(scriptInfo)
  pages.set(route, {
    route: '/' + route,
    group: groups.find(group => group.test(route)),
    gzip: infos.reduce((sum, info) => sum + info.gzip, 0),
    raw: infos.reduce((sum, info) => sum + info.raw, 0),
    libraries: [...new Set(infos.flatMap(info => info.libraries))],
  })
}

const failures = []
const report = groups.map(group => {
  const members = [...pages.values()].filter(page => page.group === group).sort((a, b) => b.gzip - a.gzip)
  for (const page of members) {
    if (page.gzip > group.budget * KB) failures.push(`${page.route} loads ${(page.gzip / KB).toFixed(0)} KB, over the ${group.name} budget of ${group.budget} KB.`)
    for (const library of page.libraries) failures.push(`${page.route} loads ${library} on arrival; it should load only when a task needs it.`)
  }
  return { group: group.name, budgetKb: group.budget, pages: members.map(({ route, gzip, raw, libraries }) => ({ route, gzipKb: +(gzip / KB).toFixed(1), rawKb: +(raw / KB).toFixed(1), libraries })) }
}).filter(entry => entry.pages.length)

const pad = (text, width) => String(text).padEnd(width)
console.log(pad('Pages', 24) + pad('Heaviest page', 34) + pad('First load (gzip)', 20) + 'Budget')
for (const entry of report) {
  const top = entry.pages[0]
  console.log(pad(entry.group, 24) + pad(top.route, 34) + pad(`${top.gzipKb.toFixed(0)} KB`, 20) + `${entry.budgetKb} KB`)
}

const jsonAt = process.argv.indexOf('--json')
if (jsonAt > 0 && process.argv[jsonAt + 1]) writeFileSync(process.argv[jsonAt + 1], JSON.stringify(report, null, 2) + '\n')

if (failures.length) {
  console.error('\n' + failures.join('\n'))
  console.error('\nMove the new weight behind next/dynamic or import(), or raise the budget in scripts/check-bundle-budget.mjs on purpose.')
  process.exit(1)
}
console.log(`\nAll ${pages.size} pages are within budget, and none loads ${onDemand.map(lib => lib.name).join(', ')} on arrival.`)
