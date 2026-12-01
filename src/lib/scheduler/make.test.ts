import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sample, slots } from '../../components/scheduler-prototype/model'
import { prepareAssistantOps } from './assistant'
import { seedTemplate } from './data'
import { buildWeek, searchLimit, withHourLimits, type BuildDraft } from './make'
import { exclusionKey } from './repair'
import { generateSchedule } from './solver'
import type { Employee, StaffingSlot } from './types'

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
  assert.equal(searchLimit(draft({ exclusions: [mark] })), 5000)
  assert.equal(searchLimit(draft({ hourLimits: { 'sample-0': 10 } })), 5000)

  // Enough people for every shift, but not enough hours for the week, so the search has to run out.
  const employees = sample().employees.map(e => ({ ...e, maxHoursPerWeek: 20 }))
  const result = buildWeek(draft({ employees, hourLimits: { 'sample-0': 19 } }), 'balanced', [])
  assert.equal(result.status, 'INFEASIBLE')
  assert.equal(result.diagnostics.at(-1)?.code, 'search_exhausted')
  const limited = employees.map(e => e.id === 'sample-0' ? { ...e, maxHoursPerWeek: 19 } : e)
  assert.deepEqual(result, generateSchedule({ employees: limited, slots, template: seedTemplate }, { maxNodes: 5000 }))
})
