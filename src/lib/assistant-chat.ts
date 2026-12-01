import { z } from 'zod'
import { businessDate } from './internal-tools/contracts'
import type { CashFigure } from './assistant-client'
import { scheduleDraftSchema, type AssistantIntent, type AssistantProposal, type AssistantQuestion, type BuildRequest, type ShiftLookup } from './scheduler/assistant'

export const CHAT_HISTORY_LIMIT = 6
export const CHAT_HISTORY_CHARS = 600

/** One chat message, with the recent messages it may follow up on and the open draft, if any. */
export const chatRequestSchema = z.object({
  text: z.string().trim().min(1).max(500),
  to: z.string().refine(value => businessDate(value) !== null),
  history: z.array(z.object({ from: z.enum(['manager', 'assistant']), text: z.string().min(1).max(CHAT_HISTORY_CHARS) })).max(CHAT_HISTORY_LIMIT),
  draft: scheduleDraftSchema.nullable(),
  // Newer parts this site can show. Any name is allowed, because a newer site can reach an older Worker.
  supports: z.array(z.string().max(40)).max(10).optional(),
})
export type ChatRequest = z.infer<typeof chatRequestSchema>

/** One message can get several answers, such as a schedule change and a cash answer. */
export type ChatPart =
  | { kind: 'schedule' } & AssistantProposal
  | { kind: 'build'; request: BuildRequest }
  | { kind: 'shifts' } & ShiftLookup
  | { kind: 'cash'; answer: string; coveredDates: { from: string; to: string } | null; figures?: CashFigure[] }
  /** intents: for an "AM or PM?" question, what the site needs to finish the change without another AI call. */
  | { kind: 'question'; question: AssistantQuestion; intents?: AssistantIntent[] }
  | { kind: 'text'; text: string }
  | { kind: 'openStation' }
  | { kind: 'failed'; error: string }
