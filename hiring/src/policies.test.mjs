import test from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
const jiti = createJiti(import.meta.url)
const { POLICIES, fillPolicy } = await jiti.import('./policies.ts')
const { PAGES } = await jiti.import('./contract.ts')
const hire = { name: 'Ana {caps} $& Pérez', store: 'CR2', position: 'Cook', startDate: '2027-01-04', payRate: '12.50', uniform: { shirts: 0, caps: 2, other: '' } }
const strings = page => [page.title, page.agree, ...page.blocks.flatMap(b => b.type === 'table' ? [...b.head, ...b.rows.flat()] : [b.text])]
const placeholders = page => strings(page).map(s => (s.match(/\{\w+/g) ?? []).sort())
// Section rows (20 and 21) have no action of their own; both languages must agree on which.
const shape = page => page.blocks.map(b => b.type === 'table' ? b.rows.map(([a, b]) => [a.match(/^\d+( [A-E])?/)?.[0], b === '']) : b.type)

test('English and Spanish have the same structure', () => {
  for (const page of PAGES) {
    assert.deepEqual(shape(POLICIES.es[page]), shape(POLICIES.en[page]), page)
    assert.deepEqual(placeholders(POLICIES.es[page]), placeholders(POLICIES.en[page]), page)
  }
})

test('corrective actions translate one to one', () => {
  const actions = lang => POLICIES[lang].rules.blocks.find(b => b.type === 'table').rows.map(row => row[1])
  const pairs = new Map(actions('en').map((en, i) => [en, actions('es')[i]]))
  assert.equal(new Set(pairs.values()).size, pairs.size)
  actions('en').forEach((en, i) => assert.equal(actions('es')[i], pairs.get(en), `row ${i}`))
})

test('fillPolicy fills everything, keeps odd names intact and does not change the source', () => {
  const before = structuredClone(POLICIES)
  for (const lang of ['en', 'es']) for (const page of PAGES)
    for (const s of strings(fillPolicy(POLICIES[lang][page], hire))) assert.doesNotMatch(s.replaceAll(hire.name, ''), /[{}]/)
  assert.deepEqual(POLICIES, before)
  assert.match(fillPolicy(POLICIES.en.cashier, hire).blocks[0].text, /between Ana \{caps\} \$& Pérez, hereinafter/)
  assert.deepEqual(fillPolicy(POLICIES.es.uniform, hire).blocks[1].rows.map(r => r[1]), ['0', '2', 'Ninguno'])
  assert.throws(() => fillPolicy({ title: '{nope}', agree: '', blocks: [] }, hire))
})
