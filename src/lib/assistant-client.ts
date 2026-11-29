import { requestJson } from './cashout-store'
import { SessionChangedError } from './internal-tools/manager-session'
import { StoreAuthError } from './schedule-store'
import type { ChatPart, ChatRequest } from './assistant-chat'

export type AssistantFailure = 'unconfigured' | 'rateLimited' | 'quota' | 'busy' | 'failed'
/** A figure the Worker read from the saved sheets, in cents. Null means that comparison is unavailable, not zero. */
export type CashFigure =
  | { kind: 'z'; store: string; date: string; turnIn: number; expected: number | null; difference: number | null }
  | { kind: 'drawer'; store: string; date: string; shift: 'AM' | 'PM'; cashier: string; turnIn: number; expected: number | null; difference: number | null }
  | { kind: 'storeTotal'; store: string; saved: number; compared: number; difference: number | null }
  | { kind: 'cashierTotal'; cashier: string; saved: number; compared: number; difference: number | null }
export class AssistantError extends Error {
  constructor(public reason: AssistantFailure) { super(reason); this.name = 'AssistantError' }
}

/** A 404 means the Worker doesn't have the chat yet, because the site and Worker are deployed separately. */
export function assistantFailure(status: number, code: unknown): AssistantFailure {
  return status === 503 || status === 404 ? 'unconfigured' : status === 429 ? 'rateLimited'
    : code === 'assistant_quota' ? 'quota' : code === 'assistant_busy' ? 'busy' : 'failed'
}

async function post(path: string, token: string, body: unknown): Promise<unknown> {
  let reply: { status: number; body: unknown }
  try {
    reply = await requestJson(path, token, { method: 'POST', body: JSON.stringify(body) }, 'Could not reach the assistant.', 90000)
  } catch (error) {
    // A changed manager session means this answer belongs to someone else's session; drop it.
    if (error instanceof SessionChangedError) throw error
    throw new AssistantError('failed')
  }
  if (reply.status === 401) throw new StoreAuthError()
  if (reply.status !== 200) throw new AssistantError(assistantFailure(reply.status, (reply.body as { error?: unknown } | null)?.error))
  return reply.body
}

export async function sendChat(request: ChatRequest, token: string): Promise<ChatPart[]> {
  const body = await post('/api/assistant/chat', token, request) as { parts?: unknown } | null
  if (!Array.isArray(body?.parts) || !body.parts.length) throw new AssistantError('failed')
  return body.parts as ChatPart[]
}
