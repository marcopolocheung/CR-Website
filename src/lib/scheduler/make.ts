import type { BuildRequest } from './assistant'
import { assignmentChanges, exclusionKey, type AssignmentChange, type RepairInput } from './repair'
import { generateSchedule, summarizeSchedule, type ScheduleSummary } from './solver'
import type { Diagnostic, Employee, GenerateScheduleResult, ScheduleAssignment, ScheduleStrategy, ShiftPeriod, WeeklyStaffingTemplate } from './types'

// shortcut: runs on the main thread with a short search, so it can miss a possible week; use a Web Worker if that happens.
export const MARKED_MAX_NODES = 5000

/** Most hours each person can work in one week of the draft, by employee ID. */
export type HourLimits = Readonly<Record<string, number>>
/** employees: approved requests are applied; this week's hour limits aren't. */
export type BuildDraft = RepairInput & { template: WeeklyStaffingTemplate; hourLimits: HourLimits }
/** Why there's no preview, as codes the chat translates. */
export type BuildReason =
  | { code: 'notEnough'; date?: string; period?: ShiftPeriod; role?: string }
  | { code: 'kept'; slotId?: string }
  /** hours: the saved limit. */
  | { code: 'notLower'; employeeId: string; hours: number }
  | { code: 'unknown' | 'notFound' | 'noPriorWeek' | 'priorFailed' | 'notReady' | 'stale' }
export type BuildPreview =
  | {
      status: 'ready'; assignments: ScheduleAssignment[]; exclusions: string[]; hourLimits: HourLimits
      changes: AssignmentChange[]; summary: ScheduleSummary
    }
  | { status: 'failed'; reasons: BuildReason[] }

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

function reasonFor({ code, day, period, role, slotId }: Diagnostic, { slots }: BuildDraft): BuildReason {
  if (code === 'invalid_locked_assignment') return { code: 'kept', ...(slotId ? { slotId } : {}) }
  if (!code.startsWith('no_') && !code.startsWith('insufficient_')) return { code: 'notFound' }
  const date = slots.find(slot => slot.day === day)?.date
  return { code: 'notEnough', ...(date ? { date } : {}), ...(period ? { period } : {}), ...(role ? { role } : {}) }
}

/** Builds the week with these changes, without changing the draft. One change that can't be used rejects them all. */
export function previewBuild(draft: BuildDraft, { strategy, changes }: BuildRequest, reference: ScheduleAssignment[]): BuildPreview {
  const failed = (...reasons: BuildReason[]): BuildPreview => ({ status: 'failed', reasons })
  let assignments = draft.assignments
  const exclusions = new Set(draft.exclusions)
  const hourLimits: Record<string, number> = { ...draft.hourLimits }
  for (const change of changes) {
    const employee = draft.employees.find(e => e.id === change.employeeId)
    if (!employee) return failed({ code: 'unknown' })
    if (change.type === 'maxHours') {
      const saved = employee.maxHoursPerWeek
      if (saved !== undefined && change.hours >= saved) return failed({ code: 'notLower', employeeId: employee.id, hours: saved })
      hourLimits[employee.id] = change.hours
    } else {
      const day = draft.slots.filter(slot => slot.date === change.date)
      if (!day.length) return failed({ code: 'unknown' })
      const off = day.filter(slot => !change.shift || slot.period === change.shift)
      for (const slot of off) exclusions.add(exclusionKey(slot, employee.id))
      // Like a call-out, this removes their Keeps on those spots.
      const ids = new Set(off.map(slot => slot.id))
      assignments = assignments.filter(a => a.employeeId !== employee.id || !ids.has(a.slotId))
    }
  }
  const next: BuildDraft = { ...draft, assignments, exclusions: [...exclusions], hourLimits }
  const result = buildWeek(next, strategy, reference)
  if (result.status === 'INFEASIBLE') {
    const reasons = new Map(result.diagnostics.map(diagnostic => reasonFor(diagnostic, draft)).map(reason => [JSON.stringify(reason), reason]))
    return failed(...reasons.values())
  }
  return {
    status: 'ready', assignments: result.assignments, exclusions: [...exclusions], hourLimits,
    changes: assignmentChanges(draft.assignments, result.assignments),
    summary: summarizeSchedule(draft.employees, draft.slots, result.assignments, reference),
  }
}
