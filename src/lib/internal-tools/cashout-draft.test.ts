import test from 'node:test'
import assert from 'node:assert/strict'
import { stepCount, readUnassignedCashout, changeCount, changeAmount, countInput, amountInput, parseCountInput, parseDenominationAmount, cashoutServerSheet, isCashoutDraftSheet } from './cashout-draft'
import { DENOMINATIONS, dayTotals } from '../cashout'
const source = () => ({ am: [{ name: 'Nombre original', counts: DENOMINATIONS.map((_,i) => i === 0 ? 3 : 0), toast: '125.50' }], pm: [], zReport: '600.25' })
test('unassigned legacy sheet retains counts, AM/PM, source names and Toast/Z text without inventing context', () => {
  const original = source(); const raw = JSON.stringify(original)
  const sheet = readUnassignedCashout(raw)
  assert.deepEqual(sheet, original)
  assert.equal(sheet?.am[0].counts[0], 3)
  assert.equal(sheet?.am[0].toast, '125.50')
  assert.equal(sheet?.zReport, '600.25')
  assert.equal('store' in sheet!, false)
  assert.equal('date' in sheet!, false)
  assert.equal(raw, JSON.stringify(original))
})
test('malformed legacy sources are rejected without coercing invalid values to zero or fabricating a sheet', () => {
  for (const raw of ['{broken source', 'null', '[]', '{}', JSON.stringify({ ...source(), am: [{ ...source().am[0], counts: [0] }] }), JSON.stringify({ ...source(), am: [{ ...source().am[0], counts: DENOMINATIONS.map(() => null) }] }), JSON.stringify({ ...source(), zReport: 0 })]) assert.equal(readUnassignedCashout(raw), null)
})
test('unknown context and credential-bearing legacy objects remain unassigned for recovery', () => {
  for (const additional of [{ store: 'CR3', date: '2026-10-24' }, { managerToken: 'synthetic-not-to-be-persisted' }, { am: [{ ...source().am[0], secret: 'synthetic' }] }]) assert.equal(readUnassignedCashout(JSON.stringify({ ...source(), ...additional })), null)
})
test('blank, explicit zero and historical unknown entry states survive serialization independently', () => {
  let cashier = { ...source().am[0], countInputs: DENOMINATIONS.map(() => '') as (string | null)[], counts: DENOMINATIONS.map(() => 0) }
  cashier = changeCount(cashier, 0, '0') as typeof cashier
  const sheet = { ...source(), am: [cashier] }
  const restored = readUnassignedCashout(JSON.stringify(sheet))!
  assert.equal(countInput(restored.am[0], 0), '0')
  assert.equal(countInput(restored.am[0], 1), '')
  assert.equal(restored.am[0].counts[0], restored.am[0].counts[1])
  const older = changeCount(source().am[0], 1, '0')
  assert.equal(older.countInputs?.[0], null)
  assert.equal(older.countInputs?.[1], '0')
  assert.equal(countInput(older, 0), '3')
})
test('invalid count text is retained for recovery and never truncated into another number', () => {
  for (const input of ['-1','1.5','2abc','1e3','100001','9007199254740993']) {
    assert.equal(parseCountInput(input), null)
    const cashier = changeCount(source().am[0], 0, input)
    assert.equal(cashier.counts[0], 0)
    assert.equal(countInput(cashier, 0), input)
    assert.ok(isCashoutDraftSheet({ ...source(), am: [cashier] }))
    assert.equal(readUnassignedCashout(JSON.stringify({ ...source(), am: [cashier] }))?.am[0].countInputs?.[0], input)
  }
  assert.equal(parseCountInput('100000'), 100000)
  assert.equal(parseCountInput('00'), 0)
  const inconsistent = { ...source(), am: [{ ...source().am[0], countInputs: ['1', ...DENOMINATIONS.slice(1).map(() => null)] }] }
  assert.equal(isCashoutDraftSheet(inconsistent), false)
})
test('server payload strips local status and preserves integer-cent totals and Toast/Z workbook semantics', () => {
  const am = changeCount(source().am[0], 0, '3')
  const pm = changeCount({ ...source().am[0], name: 'PM', toast: '0', counts: DENOMINATIONS.map(() => 0) }, 1, '2')
  const draft = { am: [am], pm: [pm], zReport: '200' }
  const wire = cashoutServerSheet(draft)
  assert.equal('countInputs' in wire.am[0], false)
  assert.deepEqual(Object.keys(wire.am[0]).sort(), ['counts','name','toast'])
  assert.deepEqual(dayTotals(draft.am, draft.pm, draft.zReport), dayTotals(wire.am, wire.pm, wire.zReport))
  assert.equal(dayTotals(wire.am, wire.pm, wire.zReport).deposit, 20000)
  wire.am[0].counts[0] = 99
  assert.equal(draft.am[0].counts[0], 3)
})

test('each bill and coin amount converts to an exact whole count and synchronizes in both directions', () => {
  for (const [index, denomination] of DENOMINATIONS.entries()) {
    const amount = (denomination * 3 / 100).toFixed(2)
    assert.equal(parseDenominationAmount(amount, denomination), 3)
    let cashier = changeAmount(source().am[0], index, amount)
    assert.equal(countInput(cashier, index), '3')
    assert.equal(amountInput(cashier, index), amount)
    cashier = changeCount(cashier, index, '7')
    assert.equal(amountInput(cashier, index), (denomination * 7 / 100).toFixed(2))
    assert.ok(isCashoutDraftSheet({ ...source(), am: [cashier] }))
    cashier = changeAmount(cashier, index, '')
    assert.equal(countInput(cashier, index), '')
    assert.equal(amountInput(cashier, index), '')
    cashier = changeAmount(cashier, index, '0.00')
    assert.equal(countInput(cashier, index), '0')
    assert.equal(amountInput(cashier, index), '0.00')
  }
})

test('nonmultiples and malformed amounts remain recoverable until corrected, without fractional bills', () => {
  for (const amount of ['10', '20.01', '-20', '1e3', '0.001', '.', '2000020']) {
    const index = DENOMINATIONS.indexOf(2000)
    assert.equal(parseDenominationAmount(amount, 2000), null, amount)
    const cashier = changeAmount(source().am[0], index, amount)
    const restored = readUnassignedCashout(JSON.stringify({ ...source(), am: [cashier], extraMoney: '1.00' }))!
    assert.ok(restored)
    assert.equal(amountInput(restored.am[0], index), amount)
    assert.equal(restored.am[0].counts[index], 0)
    assert.equal(countInput(restored.am[0], index), '')
    const fixed = changeCount(restored.am[0], index, '3')
    assert.equal(amountInput(fixed, index), '60.00')
    assert.equal(restored.extraMoney, '1.00')
  }
  assert.equal(parseDenominationAmount('2000000', 2000), 100000)
})

test('amount metadata stays local while found cash survives wire serialization and old drafts still load', () => {
  const cashier = changeAmount(source().am[0], 2, '60.00')
  const draft = { ...source(), am: [cashier], extraMoney: '1.25' }
  const wire = cashoutServerSheet(draft)
  assert.equal('amountInputs' in wire.am[0], false)
  assert.equal('countInputs' in wire.am[0], false)
  assert.equal(wire.am[0].counts[2], 3)
  assert.equal(wire.extraMoney, '1.25')
  assert.deepEqual(dayTotals(draft.am, draft.pm, draft.zReport, draft.extraMoney), dayTotals(wire.am, wire.pm, wire.zReport, wire.extraMoney))
  assert.ok(readUnassignedCashout(JSON.stringify(source())))
  assert.ok(isCashoutDraftSheet({ ...draft, extraMoney: 'invalid text retained' }))
  assert.equal(isCashoutDraftSheet({ ...draft, extraMoney: 125 }), false)
  assert.equal(isCashoutDraftSheet({ ...draft, am: [{ ...cashier, amountInputs: ['1'] }] }), false)
})

test('arrows move both boxes together without confusing blank with zero or replacing invalid entries', () => {
  const twenty = DENOMINATIONS.indexOf(2000), penny = DENOMINATIONS.indexOf(1)
  const blank = { name: '', toast: '', counts: DENOMINATIONS.map(() => 0), countInputs: DENOMINATIONS.map(() => '') }
  const shown = (cashier: typeof blank | NonNullable<ReturnType<typeof stepCount>>, index: number) => [countInput(cashier, index), amountInput(cashier, index), cashier.counts[index]]
  for (const field of ['count', 'amount'] as const) {
    assert.equal(stepCount(blank, twenty, -1, field), null)
    const one = stepCount(blank, twenty, 1, field)!
    assert.deepEqual(shown(one, twenty), ['1', '20.00', 1])
    assert.deepEqual(shown(stepCount(one, twenty, 1, field)!, twenty), ['2', '40.00', 2])
    const zero = stepCount(one, twenty, -1, field)!
    assert.deepEqual(shown(zero, twenty), ['0', '0.00', 0])
    assert.equal(stepCount(zero, twenty, -1, field), null)
    assert.equal(stepCount(changeCount(blank, twenty, '100000'), twenty, 1, field), null)
    assert.ok(isCashoutDraftSheet({ am: [one, zero], pm: [], zReport: '' }))
  }
  assert.deepEqual(shown(stepCount(changeAmount(blank, twenty, '80'), twenty, 1, 'amount')!, twenty), ['5', '100.00', 5])
  assert.deepEqual(shown(stepCount(changeCount(blank, penny, '6'), penny, 1, 'amount')!, penny), ['7', '0.07', 7])
  assert.equal(stepCount(changeCount(blank, twenty, '3x'), twenty, 1, 'count'), null)
  assert.equal(stepCount(changeAmount(blank, twenty, '30'), twenty, 1, 'amount'), null)
  assert.deepEqual(blank.countInputs, DENOMINATIONS.map(() => ''))
})
