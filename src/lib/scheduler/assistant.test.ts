import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sample, slots as fixtureSlots } from '../../components/scheduler-prototype/model'
import { answerShift, AssistantStepProblem, prepareAssistantOps, resolveBuild, resolveIntents, type AssistantIntent, resolveLookup, type ScheduleDraft } from './assistant'
import { repairSchedule } from './repair'
import { validateSchedule } from './validator'

const fixture = () => ({ ...sample(), slots: fixtureSlots })

test('a call-out takes the person off every spot that date and repair refills without them', async () => {
  const input = fixture()
  const first = input.assignments[0]
  const date = fixtureSlots.find(s => s.id === first.slotId)!.date!
  const prepared = prepareAssistantOps(input, [{ type: 'callout', employeeId: first.employeeId, date }])
  const sameDay = fixtureSlots.filter(s => s.date === date)
  assert.equal(prepared.exclusions.length, sameDay.length)
  assert(!prepared.assignments.some(a => a.employeeId === first.employeeId && sameDay.some(s => s.id === a.slotId)))
  const result = await repairSchedule({ ...input, ...prepared })
  assert(!result.assignments.some(a => a.employeeId === first.employeeId && sameDay.some(s => s.id === a.slotId)))
  assert.equal(validateSchedule({ ...input, assignments: result.assignments }).length, 0)
})

test('two moves in one proposal apply in order as Keeps', () => {
  const input = fixture()
  const { assignments } = prepareAssistantOps(input, [
    { type: 'place', slotId: fixtureSlots[4].id, employeeId: 'sample-0', fromSlotId: fixtureSlots[0].id },
    { type: 'place', slotId: fixtureSlots[13].id, employeeId: 'sample-9' },
  ])
  assert(assignments.some(a => a.slotId === fixtureSlots[4].id && a.employeeId === 'sample-0' && a.locked))
  assert(assignments.some(a => a.slotId === fixtureSlots[13].id && a.employeeId === 'sample-9' && a.locked))
})

test('remove clears one spot and marks that person not-this-shift', () => {
  const input = fixture()
  const target = input.assignments[0]
  const prepared = prepareAssistantOps(input, [{ type: 'remove', slotId: target.slotId }])
  assert(!prepared.assignments.some(a => a.slotId === target.slotId))
  assert.equal(prepared.exclusions.length, 1)
})

test('a failing step names its number and nothing is applied', () => {
  const input = fixture()
  const before = JSON.stringify(input.assignments)
  const fails = (ops: Parameters<typeof prepareAssistantOps>[1], step: number, code: string) =>
    assert.throws(() => prepareAssistantOps(input, ops), (e: unknown) => e instanceof AssistantStepProblem && e.step === step && e.problem.code === code)
  fails([{ type: 'remove', slotId: input.assignments[0].slotId }, { type: 'place', slotId: fixtureSlots[1].id, employeeId: 'sample-6' }], 2, 'unqualified')
  fails([{ type: 'callout', employeeId: 'nobody', date: fixtureSlots[0].date! }], 1, 'unknown')
  fails([{ type: 'callout', employeeId: 'sample-0', date: '1999-01-01' }], 1, 'unknown')
  assert.equal(JSON.stringify(input.assignments), before)
  input.assignments[0] = { ...input.assignments[0], locked: true }
  fails([{ type: 'place', slotId: fixtureSlots[0].id, employeeId: 'sample-2' }], 1, 'keptDestination')
})

test('a swap of two people applies when each step names the spot they leave', () => {
  const input = fixture()
  const valid = (assignments: typeof input.assignments) => validateSchedule({ ...input, assignments, requireCoverage: false }).length === 0
  const swapped = (a: typeof input.assignments[number], b: typeof a) => input.assignments.map(x =>
    x.slotId === a.slotId ? { ...x, employeeId: b.employeeId } : x.slotId === b.slotId ? { ...x, employeeId: a.employeeId } : x)
  const [a, b] = input.assignments.flatMap((x, i) => input.assignments.slice(i + 1).map(y => [x, y] as const))
    .find(([x, y]) => x.employeeId !== y.employeeId && !x.locked && !y.locked && valid(swapped(x, y)))!
  const { assignments } = prepareAssistantOps(input, [
    { type: 'place', slotId: b.slotId, employeeId: a.employeeId, fromSlotId: a.slotId },
    { type: 'place', slotId: a.slotId, employeeId: b.employeeId, fromSlotId: b.slotId },
  ])
  const at = (slotId: string) => assignments.find(x => x.slotId === slotId)
  assert.deepEqual([at(b.slotId)?.employeeId, at(a.slotId)?.employeeId], [a.employeeId, b.employeeId])
  assert(at(a.slotId)?.locked && at(b.slotId)?.locked)
})

/** Lunch (AM) is Maria and Luis, dinner (PM) is Kevin and Ana. Wednesday PM has two open server spots and one open cashier spot. */
const week = () => {
  const spot = (id: string, date: string, period: 'AM' | 'PM', role = 'server') => ({ id, date, period, role })
  const slots = ['2026-11-30', '2026-12-01', '2026-12-05'].flatMap(date => [
    spot(`${date}-am1`, date, 'AM'), spot(`${date}-am2`, date, 'AM'), spot(`${date}-pm1`, date, 'PM'), spot(`${date}-pm2`, date, 'PM')])
  const assignments = slots.map(s => ({ slotId: s.id, employeeId: { am1: 'maria', am2: 'luis', pm1: 'kevin', pm2: 'ana' }[s.id.slice(-3)]! }))
  const open = [spot('wed-1', '2026-12-02', 'PM'), spot('wed-2', '2026-12-02', 'PM'), spot('wed-c', '2026-12-02', 'PM', 'cashier')]
  return { slots: [...slots, ...open], assignments }
}
const intent = (type: AssistantIntent['type'], fields: Partial<AssistantIntent>): AssistantIntent =>
  ({ type, employeeId: null, date: null, shift: null, otherEmployeeId: null, toDate: null, toShift: null, role: null, ...fields })
const resolve = (...intents: AssistantIntent[]) => resolveIntents(intents, week())
const [MON, TUE, WED, SAT] = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-05']

test('a swap without shifts finds the one spot each person has that day', () => {
  const found = { operations: [{ type: 'swap', slotId: `${SAT}-pm1`, otherSlotId: `${SAT}-am2` }] }
  assert.deepEqual(resolve(intent('swap', { employeeId: 'kevin', date: SAT, otherEmployeeId: 'luis', toDate: SAT })), found)
  assert.deepEqual(resolve(intent('swap', { employeeId: 'kevin', date: SAT, otherEmployeeId: 'luis' })), found, 'one named day covers both people')
})

test('"instead of" replaces that person without giving them another spot', () => {
  assert.deepEqual(resolve(intent('move', { employeeId: 'luis', date: MON, shift: 'AM', otherEmployeeId: 'kevin', toDate: MON, toShift: 'PM' })),
    { operations: [{ type: 'place', slotId: `${MON}-pm1`, employeeId: 'luis', fromSlotId: `${MON}-am2` }] })
})

test('putting someone in a spot leaves their other spots alone, even when the model repeats the destination', () => {
  for (const extra of [{}, { date: TUE, shift: 'PM' }])
    assert.deepEqual(resolve(intent('place', { employeeId: 'luis', otherEmployeeId: 'ana', toDate: TUE, toShift: 'PM', ...extra })),
      { operations: [{ type: 'place', slotId: `${TUE}-pm2`, employeeId: 'luis' }] })
})

test('remove finds the spot by person, day and shift, and a call-out needs no spot', () => {
  assert.deepEqual(resolve(intent('remove', { employeeId: 'luis', date: TUE, shift: 'AM' }), intent('callout', { employeeId: 'chris', date: MON })),
    { operations: [{ type: 'remove', slotId: `${TUE}-am2` }, { type: 'callout', employeeId: 'chris', date: MON }] })
})

test('open spots are used once each, and a choice between positions is asked', () => {
  const put = (employeeId: string, role: string | null) => intent('place', { employeeId, toDate: WED, toShift: 'PM', role })
  assert.deepEqual(resolve(put('maria', 'server'), put('chris', 'server')),
    { operations: [{ type: 'place', slotId: 'wed-1', employeeId: 'maria' }, { type: 'place', slotId: 'wed-2', employeeId: 'chris' }] })
  assert.deepEqual(resolve(put('maria', null)), { operations: [], question: { code: 'whichPosition', employeeId: 'maria', date: WED, shift: 'PM' } })
})

test('anything that does not match the schedule is asked, and nothing is proposed', () => {
  const asks = (code: string, ...intents: AssistantIntent[]) => {
    const result = resolve(...intents)
    assert.deepEqual([result.operations, result.question?.code], [[], code])
  }
  const fine = intent('callout', { employeeId: 'ana', date: MON })
  asks('notWorking', fine, intent('move', { employeeId: 'luis', date: TUE, shift: 'PM', otherEmployeeId: 'ana', toDate: TUE, toShift: 'PM' }))
  asks('notWorking', intent('swap', { employeeId: 'chris', date: SAT, otherEmployeeId: 'luis', toDate: SAT }))
  asks('needDay', intent('swap', { employeeId: 'kevin', otherEmployeeId: 'luis' }))
  asks('needDay', intent('callout', { employeeId: 'kevin', date: '2027-01-01' }))
  asks('needShift', intent('place', { employeeId: 'chris', toDate: MON }))
  asks('noOpen', intent('place', { employeeId: 'chris', toDate: MON, toShift: 'PM' }))
  asks('unclear', intent('swap', { employeeId: 'kevin', date: SAT }))
  asks('unclear', intent('swap', { employeeId: 'kevin', date: SAT, otherEmployeeId: 'kevin', toDate: SAT }))
  asks('unclear', intent('remove', { employeeId: 'luis', date: TUE, shift: 'lunch' }))
  asks('unclear', intent('place', { employeeId: 'luis', otherEmployeeId: 'ana', date: MON, shift: 'AM', toDate: TUE, toShift: 'PM' }))
  asks('unclear', intent('move', { employeeId: 'luis', date: MON, shift: 'AM', otherEmployeeId: 'luis', toDate: MON, toShift: 'AM' }))
})

test('someone with two spots that day is asked about', () => {
  const double = week()
  double.assignments = double.assignments.map(a => (a.slotId === `${SAT}-am1` ? { ...a, employeeId: 'kevin' } : a))
  assert.deepEqual(resolveIntents([intent('remove', { employeeId: 'kevin', date: SAT })], double),
    { operations: [], question: { code: 'whichShift', employeeId: 'kevin', date: SAT, shift: null } })
})

test('a swap step exchanges both people at once', () => {
  const input = fixture()
  const { a, b } = swappable(input)
  const { assignments } = prepareAssistantOps(input, [{ type: 'swap', slotId: a.slotId, otherSlotId: b.slotId }])
  const at = (slotId: string) => assignments.find(x => x.slotId === slotId)
  assert.deepEqual([at(a.slotId), at(b.slotId)].map(x => [x?.employeeId, x?.locked]), [[b.employeeId, true], [a.employeeId, true]])
  assert.equal(assignments.length, input.assignments.length, 'nobody else lost a spot')
})

test('a swap step fails as a whole when either side breaks a rule', () => {
  const input = fixture()
  const { a, b } = swappable(input)
  const fails = (over: Partial<typeof input>, code: string) =>
    assert.throws(() => prepareAssistantOps({ ...input, ...over }, [{ type: 'swap', slotId: a.slotId, otherSlotId: b.slotId }]),
      (e: unknown) => e instanceof AssistantStepProblem && e.problem.code === code)
  fails({ assignments: input.assignments.map(x => (x.slotId === b.slotId ? { ...x, locked: true } : x)) }, 'keptDestination')
  fails({ assignments: input.assignments.filter(x => x.slotId !== b.slotId) }, 'unknown')
  fails({ employees: input.employees.map(e => (e.id === b.employeeId ? { ...e, recurringAvailability: {} } : e)) }, 'unavailable')
  fails({ employees: input.employees.map(e => (e.id === a.employeeId ? { ...e, roles: [] } : e)) }, 'unqualified')
})

/** Two filled spots whose people can legally trade places in the sample week. */
function swappable(input: ReturnType<typeof fixture>) {
  const traded = (x: typeof input.assignments[number], y: typeof x) => input.assignments.map(z =>
    z.slotId === x.slotId ? { ...z, employeeId: y.employeeId } : z.slotId === y.slotId ? { ...z, employeeId: x.employeeId } : z)
  for (const [i, a] of input.assignments.entries()) for (const b of input.assignments.slice(i + 1))
    if (a.employeeId !== b.employeeId && validateSchedule({ ...input, assignments: traded(a, b), requireCoverage: false }).length === 0) return { a, b }
  throw new Error('the sample week has no legal swap')
}

const lookupDraft = {
  slots: [
    { id: 'fri-pm', date: '2026-11-27', period: 'PM', start: 960 }, { id: 'fri-am', date: '2026-11-27', period: 'AM', start: 600 },
    { id: 'fri-open', date: '2026-11-27', period: 'AM', start: 630 }, { id: 'sun-am', date: '2026-11-22', period: 'AM', start: 600 },
  ],
  assignments: [{ slotId: 'fri-pm', employeeId: 'maria' }, { slotId: 'fri-am', employeeId: 'maria' }, { slotId: 'sun-am', employeeId: 'ana' }],
}

test('who is working lists every spot that day in time order, including open ones', () => {
  assert.deepEqual(resolveLookup({ employeeId: null, date: '2026-11-27', shift: null }, lookupDraft), { date: '2026-11-27', slotIds: ['fri-am', 'fri-open', 'fri-pm'] })
  assert.deepEqual(resolveLookup({ employeeId: null, date: '2026-11-27', shift: 'AM' }, lookupDraft), { date: '2026-11-27', shift: 'AM', slotIds: ['fri-am', 'fri-open'] })
})

test('one person\'s hours are only their own spots, for a day or the whole week', () => {
  assert.deepEqual(resolveLookup({ employeeId: 'maria', date: '2026-11-27', shift: null }, lookupDraft), { employeeId: 'maria', date: '2026-11-27', slotIds: ['fri-am', 'fri-pm'] })
  assert.deepEqual(resolveLookup({ employeeId: 'ana', date: null, shift: null }, lookupDraft), { employeeId: 'ana', slotIds: ['sun-am'] })
  assert.deepEqual(resolveLookup({ employeeId: 'ana', date: '2026-11-27', shift: null }, lookupDraft), { employeeId: 'ana', date: '2026-11-27', slotIds: [] })
})

test('a lookup without a usable day or shift asks instead of guessing', () => {
  assert.deepEqual(resolveLookup({ employeeId: null, date: null, shift: null }, lookupDraft), { question: { code: 'needDay' } })
  assert.deepEqual(resolveLookup({ employeeId: 'maria', date: '2027-01-01', shift: null }, lookupDraft), { question: { code: 'needDay' } })
  assert.deepEqual(resolveLookup({ employeeId: 'maria', date: '2026-11-27', shift: 'brunch' }, lookupDraft), { question: { code: 'unclear' } })
})

// --- Building the week ---

const buildDraft: ScheduleDraft = {
  weekStart: '2026-11-29',
  employees: ['maria', 'luis'].map(id => ({ id, name: id, roles: ['server'], active: true })),
  slots: [{ id: 'mon', day: 'Monday', period: 'AM', role: 'server', label: 'Server', start: 600, end: 960, required: true, date: MON }],
  assignments: [],
}
/** Fields as the model sends them, with every unused one set to null. */
const change = (type: string, fields: Record<string, unknown>) => ({ type, employeeId: 'maria', date: null, shift: null, hours: null, ...fields })

test('a build request keeps only the fields each change uses', () => {
  for (const strategy of ['balanced', 'fewestDoubles', 'similarWeek', 'fairHours']) {
    assert.deepEqual(resolveBuild(strategy, [], buildDraft), { request: { strategy, changes: [] } })
  }
  assert.deepEqual(resolveBuild('similarWeek', [
    change('off', { date: MON, hours: 5, note: 'x' }), change('off', { date: MON, shift: 'AM' }), change('off', { date: MON, shift: 'PM' }),
    change('maxHours', { employeeId: 'luis', hours: 30, date: MON }), change('maxHours', { hours: 1 }), change('maxHours', { hours: 168 }),
  ], buildDraft), { request: { strategy: 'similarWeek', changes: [
    { type: 'off', employeeId: 'maria', date: MON, shift: null }, { type: 'off', employeeId: 'maria', date: MON, shift: 'AM' }, { type: 'off', employeeId: 'maria', date: MON, shift: 'PM' },
    { type: 'maxHours', employeeId: 'luis', hours: 30 }, { type: 'maxHours', employeeId: 'maria', hours: 1 }, { type: 'maxHours', employeeId: 'maria', hours: 168 },
  ] } })
})

test('one change that cannot be used rejects the whole build', () => {
  const fine = change('maxHours', { employeeId: 'luis', hours: 30 })
  const asks = (code: string, bad: unknown) => assert.deepEqual(resolveBuild('balanced', [fine, bad], buildDraft), { question: { code } }, JSON.stringify(bad))
  for (const bad of [change('off', { employeeId: 'ghost', date: MON }), change('off', { employeeId: null, date: MON }), change('off', { date: MON, shift: 'brunch' }),
    change('mustWork', { date: MON }), change('maxHours', { hours: 0.5 }), change('maxHours', { hours: 169 }), change('maxHours', {}), change('maxHours', { hours: '30' }), change('maxHours', { hours: Infinity }), null, 'off']) asks('unclear', bad)
  for (const date of [null, '2027-01-01']) asks('needDay', change('off', { date }))
  for (const strategy of ['cheapest', '', undefined, null, 3]) assert.deepEqual(resolveBuild(strategy, [], buildDraft), { question: { code: 'unclear' } })
  assert.deepEqual(resolveBuild('balanced', Array(21).fill(fine), buildDraft), { question: { code: 'unclear' } })
  assert('request' in resolveBuild('balanced', Array(20).fill(fine), buildDraft))
})

// --- Answering "AM or PM?" ---

/** On Saturday, Kevin and Maria both work AM and PM. */
const doubles = () => {
  const { slots, assignments } = week()
  const also: Record<string, string> = { [`${SAT}-am2`]: 'kevin', [`${SAT}-pm2`]: 'maria' }
  return { slots, assignments: assignments.map(a => ({ ...a, employeeId: also[a.slotId] ?? a.employeeId })) }
}

test('choosing a shift fills in only the missing one', () => {
  const answers = (shift: 'AM' | 'PM', asked: AssistantIntent, filled: Partial<AssistantIntent>, operation: unknown) => {
    const before = JSON.stringify(asked)
    assert.match(resolveIntents([asked], doubles()).question?.code ?? '', /^(needShift|whichShift)$/)
    assert.deepEqual(answerShift([asked], doubles(), shift), { operations: [operation], intents: [{ ...asked, ...filled }] })
    assert.equal(JSON.stringify(asked), before)
  }
  answers('PM', intent('place', { employeeId: 'chris', toDate: WED, role: 'server' }), { toShift: 'PM' }, { type: 'place', slotId: 'wed-1', employeeId: 'chris' })
  // Covering for someone who works both shifts.
  answers('PM', intent('place', { employeeId: 'chris', otherEmployeeId: 'kevin', toDate: SAT }), { toShift: 'PM' }, { type: 'place', slotId: `${SAT}-pm1`, employeeId: 'chris' })
  answers('AM', intent('remove', { employeeId: 'kevin', date: SAT }), { shift: 'AM' }, { type: 'remove', slotId: `${SAT}-am2` })
  // Where a move starts, then where it ends.
  answers('AM', intent('move', { employeeId: 'kevin', date: SAT, toDate: WED, toShift: 'PM', role: 'server' }), { shift: 'AM' },
    { type: 'place', slotId: 'wed-1', employeeId: 'kevin', fromSlotId: `${SAT}-am2` })
  answers('PM', intent('move', { employeeId: 'luis', date: MON, toDate: WED, role: 'server' }), { toShift: 'PM' },
    { type: 'place', slotId: 'wed-1', employeeId: 'luis', fromSlotId: `${MON}-am2` })
})

test('a swap can ask for each person in turn', () => {
  const swap = intent('swap', { employeeId: 'kevin', date: SAT, otherEmployeeId: 'maria' })
  const first = answerShift([swap], doubles(), 'AM')
  assert.deepEqual(first, { operations: [], question: { code: 'whichShift', employeeId: 'maria', date: SAT, shift: null }, intents: [{ ...swap, shift: 'AM' }] })
  assert.deepEqual(answerShift(first.intents, doubles(), 'PM'),
    { operations: [{ type: 'swap', slotId: `${SAT}-am2`, otherSlotId: `${SAT}-pm2` }], intents: [{ ...swap, shift: 'AM', toShift: 'PM' }] })
})

test('choosing a shift leaves the other steps alone, and changes nothing when none is missing', () => {
  const clear = intent('remove', { employeeId: 'luis', date: TUE, shift: 'AM' })
  const missing = intent('remove', { employeeId: 'kevin', date: SAT })
  assert.deepEqual(answerShift([clear, missing], doubles(), 'PM'), {
    operations: [{ type: 'remove', slotId: `${TUE}-am2` }, { type: 'remove', slotId: `${SAT}-pm1` }], intents: [clear, { ...missing, shift: 'PM' }],
  })
  for (const asked of [clear, intent('remove', { employeeId: 'chris', date: TUE, shift: 'AM' }), intent('remove', { employeeId: 'kevin' })]) {
    assert.deepEqual(answerShift([asked], doubles(), 'PM'), { ...resolveIntents([asked], doubles()), intents: [asked] })
  }
})
