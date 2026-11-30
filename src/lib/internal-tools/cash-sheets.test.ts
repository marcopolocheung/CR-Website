import assert from 'node:assert/strict'
import { test } from 'node:test'
import { historySnapshot } from '../../../scripts/fixtures/import-history'
import { dayTotals } from '../cashout'
import { snapshotContext } from '../converter/import-snapshot'
import { draftRow, filterCashRows, listCashDrafts, matchesSavedDay, NO_CASH_FILTER, type CashRow, type ReadyCashDraft } from './cash-sheets'
import { businessDate } from './contracts'
import { draftKey, newDraft } from './drafts'

const sheet = () => ({ am: [{ name: 'A', counts: [3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], toast: '' }], pm: [], zReport: '' })
const memory = (entries: Record<string, string>) => ({ length: Object.keys(entries).length, key: (i: number) => Object.keys(entries)[i] ?? null, getItem: (k: string) => entries[k] ?? null })
const day = businessDate('2026-11-20')!

test('lists cash and report drafts together, leaves other tools out and keeps unreadable bytes', () => {
  const cash = newDraft({ task: 'cash-out', storeId: 'CR2', businessDate: day }, 'Ana', sheet() as never)
  const snapshot = { ...historySnapshot(), output: null }
  const hours = newDraft(snapshotContext(snapshot), 'Beto', snapshot as never)
  const form = newDraft({ task: 'form', formType: 'write-up', storeId: 'CR2', businessDate: day }, 'Ana', {})
  const moved = { ...cash, context: { ...cash.context, storeId: 'CR3' as const } }
  const entries = { [draftKey(cash)]: JSON.stringify(cash), [draftKey(hours)]: JSON.stringify(hours), [draftKey(form)]: JSON.stringify(form), other: '{}',
    [draftKey({ ...cash, id: 'moved' })]: JSON.stringify({ ...moved, id: 'moved' }), [draftKey({ ...cash, id: 'broken' })]: '{broken' }
  const before = JSON.stringify(entries), result = listCashDrafts(memory(entries))
  assert.equal(result.state, 'available')
  const ready = result.sources.filter((source): source is ReadyCashDraft => source.state === 'ready')
  assert.deepEqual(ready.map(source => source.sheet).sort(), ['cash-out', 'hours'])
  assert.deepEqual(result.sources.filter(source => source.state === 'unreadable').map(source => source.raw).sort(), [JSON.stringify({ ...moved, id: 'moved' }), '{broken'].sort())
  const row = draftRow(ready.find(source => source.sheet === 'hours')!)
  assert.deepEqual([row.start, row.end, row.store, row.name, row.status], ['2026-10-01', '2026-10-31', 'CR3', 'Beto', 'draft'])
  assert.equal(JSON.stringify(entries), before)
  assert.equal(listCashDrafts({ length: 1, key: () => { throw new Error('denied') }, getItem: () => null }).state, 'unavailable')
})

test('one search and one set of filters covers drafts, saved days and date ranges', () => {
  const row = (key: string, patch: Partial<CashRow>): CashRow => ({ key, sheet: 'cash-out', status: 'saved', store: 'CR2', start: '2026-11-20', end: '2026-11-20', name: '', updated: '', ...patch })
  const rows = [row('day', {}), row('draft', { status: 'draft', name: 'José', start: '2026-11-21', end: '2026-11-21' }), row('hours', { sheet: 'hours', store: 'CR3', start: '2026-10-01', end: '2026-10-31', name: 'Ana' })]
  const keys = (patch: object) => filterCashRows(rows, { ...NO_CASH_FILTER, ...patch }).map(item => item.key)
  assert.deepEqual(keys({}), ['draft', 'day', 'hours'])
  assert.deepEqual(keys({ query: 'jose cr2' }), ['draft'])
  assert.deepEqual(keys({ status: 'saved' }), ['day', 'hours'])
  assert.deepEqual(keys({ sheet: 'hours' }), ['hours'])
  assert.deepEqual(keys({ store: 'CR3' }), ['hours'])
  assert.deepEqual(keys({ from: '2026-10-15', to: '2026-10-16' }), ['hours'])
  assert.deepEqual(keys({ from: '2026-11-21' }), ['draft'])
})

test('a device count is grouped with a saved day only when every total matches', () => {
  const count = sheet(), totals = dayTotals(count.am, count.pm, count.zReport)
  assert.equal(matchesSavedDay(count, totals), true)
  assert.equal(matchesSavedDay(count, { ...totals, deposit: totals.deposit + 1 }), false)
  assert.equal(matchesSavedDay({ ...count, zReport: '0' }, totals), false)
  assert.equal(matchesSavedDay(count, undefined), false)
})
