import assert from 'node:assert/strict'
import test from 'node:test'
import { highlight, highlightNames } from './assistant-highlight'

const staff = [{ id: 'e1', name: 'Maria' }, { id: 'e2', name: 'Ana' }, { id: 'e3', name: 'Ana Lopez' }, { id: 'e4', name: 'José' }]
const names = highlightNames(staff, [])
const marked = (text: string, list = names) => highlight(text, list).filter(s => s.kind !== 'text').map(s => [s.kind, s.text, ...(s.id ? [s.id] : [])])

test('names, days, shifts, stores and amounts are marked, and the text is never changed', () => {
  const text = 'maria called out Friday PM. CR2 was -$1,005.50 on Nov 26, and 25 de noviembre, 2026-11-24.'
  assert.deepEqual(marked(text), [['name', 'maria', 'e1'], ['strong', 'Friday'], ['shift', 'PM'], ['strong', 'CR2'], ['strong', '-$1,005.50'],
    ['strong', 'Nov 26'], ['strong', '25 de noviembre'], ['strong', '2026-11-24']])
  for (const sample of [text, '', 'Maria', 'no matches here', 'José (viernes)']) assert.equal(highlight(sample, names).map(s => s.text).join(''), sample)
})

test('the longest whole name wins, and part of a word never matches', () => {
  assert.deepEqual(marked('Ana Lopez and Ana, not Anabel or Mariana'), [['name', 'Ana Lopez', 'e3'], ['name', 'Ana', 'e2']])
  assert.deepEqual(marked('José el sábado'), [['name', 'José', 'e4'], ['strong', 'sábado']])
})

test('a name shared by two employees never gets either color', () => {
  const shared = highlightNames([...staff, { id: 'e5', name: ' maria ' }], [])
  assert.deepEqual(marked('Maria works Friday', shared), [['strong', 'Maria'], ['strong', 'Friday']])
})

test('a cashier gets a color only when exactly one employee has that name', () => {
  const list = highlightNames(staff, ['Ana', 'Nora', '(no name)', ''])
  assert.deepEqual(marked('Ana and Nora', list), [['name', 'Ana', 'e2'], ['strong', 'Nora']])
  assert.deepEqual(marked('Ana', highlightNames([], ['Ana'])), [['strong', 'Ana']])
})

test('AM and PM in a clock time, and lowercase am, are not shift labels', () => {
  assert.deepEqual(marked('9:30 AM to 4PM, I am here AM'), [['shift', 'AM']])
  assert.deepEqual(marked('until 4 PM'), [])
  // A number that belongs to a date is not a time.
  assert.deepEqual(marked('2026-11-26 AM, Nov 4 PM'), [['strong', '2026-11-26'], ['shift', 'AM'], ['strong', 'Nov 4'], ['shift', 'PM']])
})

test('names with special characters are matched literally', () => {
  const list = highlightNames([{ id: 'x', name: 'A.J. (Lead)' }], [])
  assert.deepEqual(marked('A.J. (Lead) and AXJX Lead', list), [['name', 'A.J. (Lead)', 'x']])
})
