import assert from 'node:assert/strict'
import test from 'node:test'
import { minutes, type Employee, type ScheduleAssignment, type StaffingSlot } from '../../lib/scheduler'
import { dayHours, dayKind } from './day-hours'

const range = (start: number, end: number) => ({ start: minutes(start), end: minutes(end) })
const morning = { start: minutes(9, 30), end: minutes(16) }
const dinner = range(16, 23)
const allDay = { start: minutes(9, 30), end: minutes(23) }

test('a day is AM, PM or all day only when it covers that whole standard shift', () => {
  assert.equal(dayKind([morning]), 'am')
  assert.equal(dayKind([dinner]), 'pm')
  assert.equal(dayKind([allDay]), 'all')
  assert.equal(dayKind([morning, dinner]), 'all')
})

test('longer kitchen hours count as the standard shifts they cover', () => {
  assert.equal(dayKind([range(6, 23)]), 'all')
  assert.equal(dayKind([range(6, 16)]), 'am')
})

test('part of a standard shift is custom, and no hours is off', () => {
  assert.equal(dayKind([range(17, 23)]), 'custom')
  assert.equal(dayKind([range(9, 20)]), 'custom')
  assert.equal(dayKind([{ start: minutes(10, 30), end: minutes(17) }]), 'custom')
  assert.equal(dayKind([]), 'off')
  assert.equal(dayKind(undefined), 'off')
})

const employee: Employee = { id: 'e1', name: 'Sample', roles: ['lead'], active: true, allowDoubles: true, recurringAvailability: { Friday: [allDay] } }
const FRIDAY = '2026-11-27'
const slot = (id: string, day: StaffingSlot['day'], date: string, start: number, end: number): StaffingSlot =>
  ({ id, day, date, period: start < 16 ? 'AM' : 'PM', role: 'lead', label: 'Shift lead', start: minutes(start), end: minutes(end), required: true })
// The PM spot closes early: the caller passes the week's resolved spots, not the standard rules.
const slots = [slot('fri-pm', 'Friday', FRIDAY, 16, 21), slot('fri-am', 'Friday', FRIDAY, 10, 16), slot('sat-am', 'Saturday', '2026-11-28', 10, 16)]
const assigned = (...ids: string[]): ScheduleAssignment[] => ids.map(slotId => ({ slotId, employeeId: 'e1' }))

test('scheduled hours list every shift that person works that day, earliest first', () => {
  const result = dayHours(employee, 'Friday', FRIDAY, slots, [...assigned('fri-pm', 'fri-am', 'sat-am'), { slotId: 'fri-am', employeeId: 'someone-else' }])
  assert.deepEqual(result.shifts.map(s => [s.id, s.start, s.end]), [['fri-am', minutes(10), minutes(16)], ['fri-pm', minutes(16), minutes(21)]])
  assert.deepEqual(dayHours(employee, 'Friday', FRIDAY, slots, [{ slotId: 'fri-am', employeeId: 'someone-else' }]).shifts, [])
})

test('available hours use a dated change such as approved time off', () => {
  assert.deepEqual(dayHours(employee, 'Friday', FRIDAY, slots, []), { status: 'available', ranges: [allDay], dated: false, shifts: [] })
  const away = { ...employee, availabilityOverrides: [{ date: FRIDAY, ranges: [] }] }
  assert.deepEqual(dayHours(away, 'Friday', FRIDAY, slots, []), { status: 'unavailable', ranges: [], dated: true, shifts: [] })
  const late = { ...employee, availabilityOverrides: [{ date: FRIDAY, ranges: [dinner] }] }
  assert.deepEqual(dayHours(late, 'Friday', FRIDAY, slots, []).ranges, [dinner])
  assert.equal(dayHours(away, 'Friday', '2026-12-04', slots, []).dated, false)
})

test('a suspended or off-the-list person is never shown as available, but their shifts still appear', () => {
  const suspended = dayHours({ ...employee, suspendedFrom: '2026-11-26', suspendedUntil: FRIDAY }, 'Friday', FRIDAY, slots, assigned('fri-am'))
  assert.equal(suspended.status, 'suspended')
  assert.deepEqual(suspended.ranges, [])
  assert.deepEqual(suspended.shifts.map(s => s.id), ['fri-am'])
  const inactive = dayHours({ ...employee, active: false }, 'Friday', FRIDAY, slots, assigned('fri-am'))
  assert.equal(inactive.status, 'inactive')
  assert.deepEqual(inactive.shifts.map(s => s.id), ['fri-am'])
})
