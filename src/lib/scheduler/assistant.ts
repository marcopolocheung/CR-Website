import { z } from 'zod'
import { businessDate } from '../internal-tools/contracts'
import { exclusionKey, preparePlacement, prepareRemoval, prepareSwap, RepairProblem, type RepairInput } from './repair'
import { DAYS, PERIODS, SCHEDULE_STRATEGIES, type ScheduleAssignment, type ScheduleStrategy, type ShiftPeriod } from './types'

/** What the assistant may propose. Each step goes through the same repair checks as a manual edit. */
export type AssistantOp =
  | { type: 'callout'; employeeId: string; date: string }
  | { type: 'remove'; slotId: string }
  | { type: 'place'; slotId: string; employeeId: string; fromSlotId?: string }
  | { type: 'swap'; slotId: string; otherSlotId: string }
/** What the code needs to ask when the request doesn't match exactly one thing in the draft. */
export type AssistantQuestion = {
  code: 'unclear' | 'needDay' | 'needShift' | 'notWorking' | 'whichShift' | 'whichPosition' | 'noOpen' | 'buildOnly'
  employeeId?: string; date?: string; shift?: string | null
}
export type AssistantProposal = { reply: string; operations: AssistantOp[]; question?: AssistantQuestion }
/**
 * What the manager asked for, as read by the model, which never sees or picks spots.
 * date/shift: where the employee works now. toDate/toShift: where they go, or the other person's spot in a swap.
 */
export type AssistantIntent = {
  type: AssistantOp['type'] | 'move'
  employeeId: string | null; date: string | null; shift: string | null
  otherEmployeeId: string | null; toDate: string | null; toShift: string | null; role: string | null
}

/** Rules for one build. They can only make the saved rules stricter. */
export type BuildChange =
  | { type: 'off'; employeeId: string; date: string; shift: ShiftPeriod | null }
  | { type: 'maxHours'; employeeId: string; hours: number }
/** How to build the whole week. The browser runs the scheduler; the model never sees who works when. */
export type BuildRequest = { strategy: ScheduleStrategy; changes: BuildChange[] }

const id = z.string().min(1).max(128)
const date = z.string().refine(value => businessDate(value) !== null)
/** The draft on screen, as sent to the Worker. Caps match agent-contracts. */
export const scheduleDraftSchema = z.object({
  weekStart: date,
  employees: z.array(z.object({ id, name: z.string().min(1).max(120), roles: z.array(z.string().max(40)).max(40), active: z.boolean() })).max(100),
  slots: z.array(z.object({ id, day: z.enum(DAYS), period: z.enum(PERIODS), role: z.string().max(40), label: z.string().max(60),
    start: z.number().int().min(0).max(1439), end: z.number().int().max(2880), required: z.boolean(), date })).max(200),
  assignments: z.array(z.object({ slotId: id, employeeId: id, locked: z.boolean().optional() })).max(200),
})
export const scheduleAssistantRequestSchema = scheduleDraftSchema.extend({ text: z.string().trim().min(1).max(500) })
export type ScheduleDraft = z.infer<typeof scheduleDraftSchema>
export type ScheduleAssistantRequest = z.infer<typeof scheduleAssistantRequestSchema>

/** True for questions that AM or PM alone answers. */
export const asksForShift = (question?: AssistantQuestion) => question?.code === 'needShift' || question?.code === 'whichShift'

/** The shift an "AM or PM?" question is about. */
type ShiftField = 'shift' | 'toShift'
class NeedsAnswer extends Error {
  constructor(public question: AssistantQuestion, public field?: ShiftField) { super(question.code) }
}
type IntentDraft = {
  slots: readonly { id: string; date?: string; period: string; role: string }[]
  assignments: readonly { slotId: string; employeeId: string }[]
}
type Resolved = { operations: AssistantOp[]; question?: AssistantQuestion }

/** Finds the exact spots for each request. If anything doesn't match exactly, it returns a question and no steps. */
export function resolveIntents(intents: readonly AssistantIntent[], draft: IntentDraft): Resolved {
  return resolveWithMissing(intents, draft).resolved
}

/** Fills in the shift that resolveIntents asked about, then tries again. With no shift missing, nothing changes. */
export function answerShift(intents: readonly AssistantIntent[], draft: IntentDraft, shift: ShiftPeriod): Resolved & { intents: AssistantIntent[] } {
  const { missing } = resolveWithMissing(intents, draft)
  const answered = intents.map((intent, index) => missing?.index === index ? { ...intent, [missing.field]: shift } : intent)
  return { ...resolveIntents(answered, draft), intents: answered }
}

function resolveWithMissing(intents: readonly AssistantIntent[], draft: IntentDraft): { resolved: Resolved; missing?: { index: number; field: ShiftField } } {
  const holder = new Map(draft.assignments.map(a => [a.slotId, a.employeeId]))
  const taken = new Set<string>()
  const ask = (question: AssistantQuestion, field?: ShiftField): never => { throw new NeedsAnswer(question, field) }
  const day = (value: string | null) => (value && draft.slots.some(s => s.date === value) ? value : ask({ code: 'needDay' }))
  const period = (value: string | null | undefined) =>
    (value == null ? null : PERIODS.some(p => p === value) ? value : ask({ code: 'unclear' }))
  const on = (date: string, shift: string | null) => draft.slots.filter(s => s.date === date && (!shift || s.period === shift))

  const spotOf = (employeeId: string, date: string, shift: string | null, field: ShiftField) => {
    const found = on(date, shift).filter(s => holder.get(s.id) === employeeId)
    if (found.length === 1) return found[0].id
    return ask({ code: !found.length ? 'notWorking' : shift ? 'unclear' : 'whichShift', employeeId, date, shift }, found.length && !shift ? field : undefined)
  }
  const destination = (employeeId: string, otherEmployeeId: string | null, date: string, shift: string | null, role: string | null) => {
    if (otherEmployeeId) return spotOf(otherEmployeeId, date, shift, 'toShift')
    if (!shift) return ask({ code: 'needShift', employeeId, date }, 'toShift')
    const open = on(date, shift).filter(s => !holder.get(s.id) && !taken.has(s.id) && (!role || s.role === role))
    if (!open.length) return ask({ code: 'noOpen', employeeId, date, shift })
    if (new Set(open.map(s => s.role)).size > 1) return ask({ code: 'whichPosition', employeeId, date, shift })
    taken.add(open[0].id)
    return open[0].id
  }

  const resolve = (intent: AssistantIntent): AssistantOp => {
    const { type, employeeId, otherEmployeeId = null, role = null } = intent
    const shift = period(intent.shift), toShift = period(intent.toShift)
    const date = intent.date ?? null, toDate = intent.toDate ?? null
    if (!employeeId) return ask({ code: 'unclear' })
    if (type === 'callout') return { type, employeeId, date: day(date) }
    if (type === 'remove') return { type, slotId: spotOf(employeeId, day(date), shift, 'shift') }
    if (type === 'swap') {
      if (!otherEmployeeId || otherEmployeeId === employeeId) return ask({ code: 'unclear' })
      return { type, slotId: spotOf(employeeId, day(date ?? toDate), shift, 'shift'), otherSlotId: spotOf(otherEmployeeId, day(toDate ?? date), toShift, 'toShift') }
    }
    if (type === 'place') {
      // Placing someone never takes them off another spot, so a different "from" contradicts the request.
      const at = toDate ?? date, when = toShift ?? shift
      if ((date && date !== at) || (shift && shift !== when)) return ask({ code: 'unclear' })
      return { type, slotId: destination(employeeId, otherEmployeeId, day(at), when, role), employeeId }
    }
    if (type !== 'move') return ask({ code: 'unclear' })
    const fromSlotId = spotOf(employeeId, day(date), shift, 'shift')
    const slotId = destination(employeeId, otherEmployeeId, day(toDate ?? date), toShift, role)
    return slotId === fromSlotId ? ask({ code: 'unclear' }) : { type: 'place', slotId, employeeId, fromSlotId }
  }

  const operations: AssistantOp[] = []
  try {
    for (const intent of intents) operations.push(resolve(intent))
    return { resolved: { operations } }
  } catch (error) {
    if (!(error instanceof NeedsAnswer)) throw error
    return {
      resolved: { operations: [], question: error.question },
      ...(error.field ? { missing: { index: operations.length, field: error.field } } : {}),
    }
  }
}

const MAX_BUILD_CHANGES = 20

/** Checks the model's build. One change that can't be used rejects them all, so a build never leaves part of a request out. */
export function resolveBuild(strategy: unknown, changes: readonly unknown[], draft: ScheduleDraft): { request: BuildRequest } | { question: AssistantQuestion } {
  const unclear = { question: { code: 'unclear' as const } }
  const picked = SCHEDULE_STRATEGIES.find(known => known === strategy)
  if (!picked || changes.length > MAX_BUILD_CHANGES) return unclear
  const request: BuildRequest = { strategy: picked, changes: [] }
  for (const raw of changes) {
    const { type, employeeId, date, shift, hours } = (raw ?? {}) as Record<string, unknown>
    const employee = draft.employees.find(e => e.id === employeeId)
    if (!employee) return unclear
    if (type === 'maxHours') {
      if (typeof hours !== 'number' || !(hours >= 1 && hours <= 168)) return unclear
      request.changes.push({ type, employeeId: employee.id, hours })
    } else if (type === 'off') {
      const period = PERIODS.find(known => known === shift) ?? null
      if (shift != null && !period) return unclear
      const day = draft.slots.find(slot => slot.date === date)?.date
      if (!day) return { question: { code: 'needDay' } }
      request.changes.push({ type, employeeId: employee.id, date: day, shift: period })
    } else return unclear
  }
  return { request }
}

/** The spots that answer a question about hours. With employeeId, only theirs. Without it, everyone's, including open spots. */
export type ShiftLookup = { employeeId?: string; date?: string; shift?: string; slotIds: string[] }

/** Code finds the hours; the model only says which person, day and shift were asked about. */
export function resolveLookup({ employeeId, date, shift }: { employeeId: string | null; date: string | null; shift: string | null }, draft: {
  slots: readonly { id: string; date?: string; period: string; start: number }[]
  assignments: readonly { slotId: string; employeeId: string }[]
}): ShiftLookup | { question: AssistantQuestion } {
  if (date ? !draft.slots.some(s => s.date === date) : !employeeId) return { question: { code: 'needDay' } }
  if (shift && !PERIODS.some(p => p === shift)) return { question: { code: 'unclear' } }
  const theirs = new Set(draft.assignments.filter(a => a.employeeId === employeeId).map(a => a.slotId))
  const found = draft.slots.filter(s => (!date || s.date === date) && (!shift || s.period === shift) && (!employeeId || theirs.has(s.id)))
    .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.start - b.start)
  return { ...(employeeId ? { employeeId } : {}), ...(date ? { date } : {}), ...(shift ? { shift } : {}), slotIds: found.map(s => s.id) }
}

/** A failed step, numbered from 1 so the UI can say which one. */
export class AssistantStepProblem extends RepairProblem {
  constructor(public step: number, public problem: RepairProblem) { super(problem.code, problem.detail) }
}

/** Folds the proposal into one draft edit for useDraftAdjustment; any failing step rejects the whole proposal. */
export function prepareAssistantOps(input: RepairInput, ops: readonly AssistantOp[]): { assignments: ScheduleAssignment[]; exclusions: string[] } {
  let assignments = input.assignments
  let exclusions = [...(input.exclusions ?? [])]
  ops.forEach((op, index) => {
    const current = { ...input, assignments, exclusions }
    try {
      if (op.type === 'place') {
        // In a swap, the first step already took this person's old spot, so there is nothing left to clear.
        const holds = (list: ScheduleAssignment[]) => list.some(a => a.slotId === op.fromSlotId && a.employeeId === op.employeeId)
        assignments = preparePlacement(current, holds(input.assignments) && !holds(assignments) ? { slotId: op.slotId, employeeId: op.employeeId } : op)
      }
      else if (op.type === 'swap') assignments = prepareSwap(current, op.slotId, op.otherSlotId)
      else if (op.type === 'remove') ({ assignments, exclusions } = prepareRemoval(current, op.slotId))
      else {
        const day = input.slots.filter(slot => slot.date === op.date)
        if (!day.length || !input.employees.some(e => e.id === op.employeeId)) throw new RepairProblem('unknown')
        // Every spot that date, so the refill can't move them into the other shift.
        const keys = day.map(slot => exclusionKey(slot, op.employeeId))
        exclusions = [...exclusions.filter(key => !keys.includes(key)), ...keys]
        const ids = new Set(day.map(slot => slot.id))
        assignments = assignments.filter(a => !(a.employeeId === op.employeeId && ids.has(a.slotId)))
      }
    } catch (error) {
      throw error instanceof RepairProblem ? new AssistantStepProblem(index + 1, error) : error
    }
  })
  return { assignments, exclusions }
}
