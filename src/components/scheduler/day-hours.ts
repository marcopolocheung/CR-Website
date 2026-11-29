import { getEmployeeAvailability, isSuspendedOn, rangesOverlap, type DayOfWeek, type Employee, type ScheduleAssignment, type StaffingSlot, type TimeRange } from '../../lib/scheduler'
import { amShift, pmShift } from './helpers'

export type DayKind = 'am' | 'pm' | 'all' | 'custom' | 'off'
export type DayHours = { status: 'available' | 'unavailable' | 'suspended' | 'inactive'; ranges: TimeRange[]; dated: boolean; shifts: StaffingSlot[] }

/** The standard shifts these hours fully cover. Part of a shift is custom, so the color never promises more than the hours do. */
export function dayKind(ranges: TimeRange[] = []): DayKind {
  if (!ranges.length) return 'off'
  const covers = (shift: TimeRange) => ranges.some(range => range.start <= shift.start && range.end >= shift.end)
  const touches = (shift: TimeRange) => ranges.some(range => rangesOverlap(range, shift))
  if (covers(amShift) && covers(pmShift)) return 'all'
  if (covers(amShift) && !touches(pmShift)) return 'am'
  return covers(pmShift) && !touches(amShift) ? 'pm' : 'custom'
}

/** Pass the week's resolved spots and employees with approved requests, so special hours and time off are included. */
export function dayHours(employee: Employee, day: DayOfWeek, date: string, slots: readonly StaffingSlot[], assignments: readonly ScheduleAssignment[]): DayHours {
  const mine = new Set(assignments.filter(a => a.employeeId === employee.id).map(a => a.slotId))
  const shifts = slots.filter(slot => slot.day === day && mine.has(slot.id)).sort((a, b) => a.start - b.start)
  // Availability doesn't include suspensions, so check them separately.
  const away = !employee.active ? 'inactive' : isSuspendedOn(employee, date) ? 'suspended' : null
  const ranges = away ? [] : getEmployeeAvailability(employee, day, date)
  return { status: away ?? (ranges.length ? 'available' : 'unavailable'), ranges,
    dated: !away && !!employee.availabilityOverrides?.some(item => item.date === date), shifts }
}
