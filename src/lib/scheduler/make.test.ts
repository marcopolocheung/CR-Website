import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sample, slots } from '../../components/scheduler-prototype/model'
import { prepareAssistantOps } from './assistant'
import { seedTemplate } from './data'
import { buildWeek, previewBuild, searchLimit, withHourLimits, type BuildDraft, type BuildPreview } from './make'
import { exclusionKey } from './repair'
import { generateSchedule } from './solver'
import { hoursFor } from './time'
import type { Employee, StaffingSlot } from './types'
import { validateSchedule } from './validator'

// `slots` is always passed, so the template is never read.
const draft = (extra: Partial<BuildDraft> = {}): BuildDraft => ({ ...sample(), slots, template: seedTemplate, hourLimits: {}, ...extra })
const dateOf = (slotId: string) => slots.find(slot => slot.id === slotId)!.date!

const spot: StaffingSlot = { id: 'spot', day: 'Monday', date: '2026-11-16', period: 'AM', role: 'server', label: 'Server', start: 600, end: 960, required: true }
const server: Employee = { id: 'ana', name: 'Ana', roles: ['server'], recurringAvailability: { Monday: [{ start: 540, end: 1380 }] }, active: true, allowDoubles: false }
const oneSpot = (slot: StaffingSlot, kept: boolean) => generateSchedule({ employees: [server], slots: [slot], template: seedTemplate }, {
  exclusions: [exclusionKey(slot, 'ana')], existingAssignments: kept ? [{ slotId: slot.id, employeeId: 'ana', locked: true }] : [],
})

test('a rebuild never uses someone on a day they called out', () => {
  const input = sample()
  assert.equal(input.assignments.length, 28)
  input.assignments.forEach(({ employeeId, slotId }, index) => {
    const date = dateOf(slotId)
    const { exclusions } = prepareAssistantOps({ ...input, slots }, [{ type: 'callout', employeeId, date }])
    const result = generateSchedule({ employees: input.employees, slots, template: seedTemplate }, { exclusions })
    if (index === 0) assert.equal(result.status, 'FEASIBLE')
    assert(!result.assignments.some(a => a.employeeId === employeeId && dateOf(a.slotId) === date), `${employeeId} called out on ${date}`)
  })
})

test('Build week passes the marks to the scheduler', () => {
  const input = sample()
  // Some of these people are put back that day when marks are ignored.
  for (const { employeeId, slotId } of input.assignments) {
    const { exclusions } = prepareAssistantOps({ ...input, slots }, [{ type: 'callout', employeeId, date: dateOf(slotId) }])
    const result = buildWeek(draft({ exclusions }), 'balanced', [])
    assert(!result.assignments.some(a => a.employeeId === employeeId && dateOf(a.slotId) === dateOf(slotId)))
  }
})

test('a Keep wins over a mark', () => {
  assert.deepEqual(oneSpot(spot, true).assignments, [{ slotId: 'spot', employeeId: 'ana', locked: true }])
  const without = oneSpot(spot, false)
  assert.equal(without.status, 'INFEASIBLE')
  assert(without.diagnostics.some(d => d.code === 'no_server_candidate' && d.slotId === 'spot'))
})

test('optional spots follow marks', () => {
  const optional = { ...spot, required: false }
  assert.deepEqual(oneSpot(optional, false).assignments, [])
  // Without the mark, the same person fills it.
  assert.equal(generateSchedule({ employees: [server], slots: [optional], template: seedTemplate }).assignments[0]?.employeeId, 'ana')
})

test('hour limits only lower saved limits', () => {
  const employees = [{ ...server, maxHoursPerWeek: 32 }, { ...server, id: 'ben', maxHoursPerWeek: 20 }, { ...server, id: 'cal' }, { ...server, id: 'dee', maxHoursPerWeek: 40 }]
  const before = JSON.stringify(employees)
  assert.deepEqual(withHourLimits(employees, { ana: 30, ben: 30, cal: 30 }).map(e => e.maxHoursPerWeek), [30, 20, 30, 40])
  assert.equal(JSON.stringify(employees), before)
})

test('only marks and limits for this week shorten the search', () => {
  const mark = exclusionKey(slots[0], 'sample-9')
  assert.equal(searchLimit(draft()), undefined)
  assert.equal(searchLimit(draft({ exclusions: [mark.replace('2026-11-16', '2026-11-23')] })), undefined)
  assert.equal(searchLimit(draft({ exclusions: [mark] })), 1000)
  assert.equal(searchLimit(draft({ hourLimits: { 'sample-0': 10 } })), 1000)

  // Enough people for every shift, but not enough hours for the week, so the search has to run out.
  const employees = sample().employees.map(e => ({ ...e, maxHoursPerWeek: 20 }))
  const result = buildWeek(draft({ employees, hourLimits: { 'sample-0': 19 } }), 'balanced', [])
  assert.equal(result.status, 'INFEASIBLE')
  assert.equal(result.diagnostics.at(-1)?.code, 'search_exhausted')
  const limited = employees.map(e => e.id === 'sample-0' ? { ...e, maxHoursPerWeek: 19 } : e)
  assert.deepEqual(result, generateSchedule({ employees: limited, slots, template: seedTemplate }, { maxNodes: 1000 }))
})

// --- Previews ---

const MONDAY = '2026-11-16'
function ready(preview: BuildPreview) {
  assert(preview.status === 'ready', JSON.stringify(preview))
  return preview
}
const reasons = (preview: BuildPreview) => preview.status === 'failed' ? preview.reasons : assert.fail('expected no preview')
const keep = (employeeId: string) => sample().assignments.map(a => a.employeeId === employeeId ? { ...a, locked: true } : a)

test('a day off and an hour limit are both followed', () => {
  const input = draft()
  const before = JSON.stringify(input)
  const preview = ready(previewBuild(input, { strategy: 'balanced', changes: [
    { type: 'off', employeeId: 'sample-1', date: MONDAY, shift: null },
    { type: 'maxHours', employeeId: 'sample-0', hours: 14 },
  ] }, input.assignments))
  assert(!preview.assignments.some(a => a.employeeId === 'sample-1' && dateOf(a.slotId) === MONDAY))
  const hours = preview.assignments.filter(a => a.employeeId === 'sample-0').reduce((sum, a) => sum + hoursFor(slots.find(s => s.id === a.slotId)!), 0)
  assert(hours <= 14, `${hours} hours`)
  assert.deepEqual(preview.hourLimits, { 'sample-0': 14 })
  const employees = input.employees.map(e => e.id === 'sample-0' ? { ...e, maxHoursPerWeek: 14 } : e)
  assert.deepEqual(validateSchedule({ employees, slots, assignments: preview.assignments }), [])
  // Every changed spot is listed, and nothing else.
  const changed = slots.filter(s => input.assignments.find(a => a.slotId === s.id)?.employeeId !== preview.assignments.find(a => a.slotId === s.id)?.employeeId)
  assert.deepEqual(preview.changes.map(c => c.slotId).sort(), changed.map(s => s.id).sort())
  assert.equal(JSON.stringify(input), before)
})

test("AM off doesn't block PM", () => {
  const preview = ready(previewBuild(draft(), { strategy: 'balanced', changes: [{ type: 'off', employeeId: 'sample-1', date: MONDAY, shift: 'AM' }] }, []))
  assert.deepEqual(preview.exclusions, [`${MONDAY}|AM|server|sample-1`, `${MONDAY}|AM|cashier|sample-1`])
})

test('marks already in the draft stay, without repeats', () => {
  const marks = ['2026-11-20|PM|server|sample-2', `${MONDAY}|AM|server|sample-1`]
  const preview = ready(previewBuild(draft({ exclusions: marks }), { strategy: 'balanced', changes: [{ type: 'off', employeeId: 'sample-1', date: MONDAY, shift: 'AM' }] }, []))
  assert.deepEqual([...preview.exclusions].sort(), [...marks, `${MONDAY}|AM|cashier|sample-1`].sort())
})

test("off removes that person's Keep and shows it", () => {
  const assignments = sample().assignments.map((a, index) => index === 0 || index === 5 ? { ...a, locked: true } : a)
  assert.equal(assignments[0].employeeId, 'sample-0')
  const preview = ready(previewBuild(draft({ assignments }), { strategy: 'balanced', changes: [{ type: 'off', employeeId: 'sample-0', date: MONDAY, shift: null }] }, []))
  const change = preview.changes.find(c => c.slotId === assignments[0].slotId)
  assert.deepEqual([change?.before, change?.releasedKeep], ['sample-0', true])
  assert.notEqual(change?.after, 'sample-0')
  assert.deepEqual(preview.assignments.find(a => a.slotId === assignments[5].slotId), assignments[5])
})

test('a limit must be lower than the saved one', () => {
  const limit = (hours: number, hourLimits = {}) =>
    previewBuild(draft({ hourLimits }), { strategy: 'balanced', changes: [{ type: 'maxHours', employeeId: 'sample-0', hours }] }, [])
  for (const hours of [32, 45]) assert.deepEqual(reasons(limit(hours)), [{ code: 'notLower', employeeId: 'sample-0', hours: 32 }])
  // Compared with the saved 32, not the draft's 25, so a draft limit can be raised again.
  assert.deepEqual(ready(limit(30, { 'sample-0': 25, 'sample-1': 20 })).hourLimits, { 'sample-0': 30, 'sample-1': 20 })
})

test('a Keep over the hour limit stops the build', () => {
  const preview = previewBuild(draft({ assignments: keep('sample-0') }), { strategy: 'balanced', changes: [{ type: 'maxHours', employeeId: 'sample-0', hours: 10 }] }, [])
  const [reason, ...others] = reasons(preview)
  assert.equal(others.length, 0)
  assert(reason.code === 'kept' && keep('sample-0').some(a => a.locked && a.slotId === reason.slotId), JSON.stringify(reason))
  assert(!('assignments' in preview))
})

test('failures are translated codes', () => {
  const one: BuildDraft = { employees: [server], slots: [spot], assignments: [], template: seedTemplate, hourLimits: {} }
  assert.deepEqual(reasons(previewBuild(one, { strategy: 'balanced', changes: [{ type: 'off', employeeId: 'ana', date: MONDAY, shift: null }] }, [])), [
    { code: 'notEnough', date: MONDAY, period: 'AM', role: 'server' },
    { code: 'notEnough', date: MONDAY, period: 'AM' },
  ])
  const employees = sample().employees.map(e => ({ ...e, maxHoursPerWeek: 20 }))
  assert.deepEqual(reasons(previewBuild(draft({ employees, hourLimits: { 'sample-0': 19 } }), { strategy: 'balanced', changes: [] }, [])), [{ code: 'notFound' }])
})

test('one unknown person or date rejects every change', () => {
  const fine = { type: 'maxHours', employeeId: 'sample-0', hours: 20 } as const
  for (const bad of [{ type: 'off', employeeId: 'nobody', date: MONDAY, shift: null }, { type: 'off', employeeId: 'sample-1', date: '1999-01-01', shift: null },
    { type: 'maxHours', employeeId: 'nobody', hours: 20 }] as const) {
    assert.deepEqual(reasons(previewBuild(draft(), { strategy: 'balanced', changes: [fine, bad] }, [])), [{ code: 'unknown' }])
  }
})

test('like last week follows the schedule it is given', () => {
  const reference = generateSchedule({ employees: sample().employees, slots, template: seedTemplate }, { strategy: 'fairHours' }).assignments
  const preview = ready(previewBuild(draft(), { strategy: 'similarWeek', changes: [] }, reference))
  assert.equal(preview.summary.keptFromReference, 28)
})
