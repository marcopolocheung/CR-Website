import type { RepairInput } from './repair'
import { generateSchedule } from './solver'
import type { Employee, GenerateScheduleResult, ScheduleAssignment, ScheduleStrategy, WeeklyStaffingTemplate } from './types'

// shortcut: runs on the main thread with a short search, so it can miss a possible week; use a Web Worker if that happens.
export const MARKED_MAX_NODES = 5000

/** Most hours each person can work in one week of the draft, by employee ID. */
export type HourLimits = Readonly<Record<string, number>>
/** employees: approved requests are applied; this week's hour limits aren't. */
export type BuildDraft = RepairInput & { template: WeeklyStaffingTemplate; hourLimits: HourLimits }

/** A draft limit can only lower the saved one. */
export function withHourLimits(employees: Employee[], limits: HourLimits = {}): Employee[] {
  return employees.map(employee => {
    const limit = limits[employee.id]
    return limit === undefined ? employee : { ...employee, maxHoursPerWeek: Math.min(limit, employee.maxHoursPerWeek ?? limit) }
  })
}

/** Marks and limits make an impossible week more likely, and a full search for one can freeze the page for about a minute. */
export function searchLimit({ slots, exclusions = [], hourLimits }: BuildDraft): number | undefined {
  const dates = new Set(slots.map(slot => slot.date ?? slot.day))
  return Object.keys(hourLimits).length || exclusions.some(key => dates.has(key.split('|')[0])) ? MARKED_MAX_NODES : undefined
}

/** Build week and the chat both use this, so the same draft and settings give the same result. */
export function buildWeek(draft: BuildDraft, strategy: ScheduleStrategy, reference: ScheduleAssignment[]): GenerateScheduleResult {
  const { employees, slots, template, assignments, exclusions, hourLimits } = draft
  return generateSchedule({ employees: withHourLimits(employees, hourLimits), slots, template }, {
    strategy, referenceAssignments: reference, exclusions, maxNodes: searchLimit(draft),
    existingAssignments: assignments.filter(assignment => assignment.locked),
  })
}
