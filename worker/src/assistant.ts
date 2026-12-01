import { cashierTotals, formatCents, toCents } from '../../src/lib/cashout'
import { asksForShift, resolveBuild, resolveIntents, resolveLookup, type AssistantIntent, type AssistantProposal, type ScheduleAssistantRequest, type ScheduleDraft } from '../../src/lib/scheduler/assistant'
import type { ChatPart, ChatRequest } from '../../src/lib/assistant-chat'
import type { CashFigure } from '../../src/lib/assistant-client'
import type { CashoutDay } from './index'

export const ASSISTANT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
/** Cloudflare Workers AI login: an API token limited to Workers AI, and the account it belongs to. */
export type WorkersAi = { token: string; accountId: string }

const nullable = (type: string) => ({ type: [type, 'null'] })
const objectSchema = (properties: Record<string, unknown>) =>
  ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties })

/** One structured-output call. Throws on an HTTP error, a cut-off or blocked reply, or bad JSON; the route turns that into a 502. */
async function ask<T>(ai: WorkersAi, system: string, content: string, schema: Record<string, unknown>): Promise<T> {
  // The OpenAI-compatible endpoint: a stable request shape with no SDK in the dashboard bundle.
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ai.accountId}/ai/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ai.token}` },
    body: JSON.stringify({
      model: ASSISTANT_MODEL,
      // The default of 256 cuts answers off. Prompt and reply together must fit in 24,000 tokens.
      max_tokens: 2000,
      messages: [{ role: 'system', content: system }, { role: 'user', content }],
      response_format: { type: 'json_schema', json_schema: { name: 'reply', strict: true, schema } },
    }),
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok) throw new Error(`assistant_http_${response.status}`)
  const choice = (await response.json() as { choices?: { finish_reason?: string; message?: { content?: unknown } }[] }).choices?.[0]
  if (choice?.finish_reason !== 'stop' || typeof choice.message?.content !== 'string') throw new Error(`assistant_stop_${choice?.finish_reason}`)
  return JSON.parse(choice.message.content) as T
}

/** The error code the panels translate; anything unrecognized stays the general failure. */
export function assistantErrorCode(error: unknown) {
  if (!(error instanceof Error)) return 'assistant_failed'
  if (error.name === 'TimeoutError' || error.message.startsWith('assistant_http_5')) return 'assistant_busy'
  return error.message === 'assistant_http_429' ? 'assistant_quota' : 'assistant_failed'
}

// --- Cash questions (read-only) ---

const money = (cents: number | null) => (cents === null ? null : formatCents(cents))
const typed = (text: string | undefined) => (text?.trim() ? toCents(text) : null)

/** Totals cover only figures that have a comparison; with none, the total is null, not $0. */
function summarize(list: { difference: number | null }[]) {
  const known = list.flatMap(({ difference }) => (difference === null ? [] : [difference]))
  return {
    saved: list.length, compared: known.length,
    over: known.filter(cents => cents > 0).length, short: known.filter(cents => cents < 0).length, even: known.filter(cents => cents === 0).length,
    difference: known.length ? known.reduce((sum, cents) => sum + cents, 0) : null,
  }
}

type DayFigure = Extract<CashFigure, { kind: 'z' }>
type DrawerFigure = Extract<CashFigure, { kind: 'drawer' }>
function groupBy<T>(list: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>()
  for (const item of list) groups.set(key(item), [...(groups.get(key(item)) ?? []), item])
  return [...groups]
}

/** "Nov 25": the model sometimes copied years wrong, so it never sees them. Saved days span 30 dates, so this stays unique. */
const shortDate = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function cashRows(days: CashoutDay[]) {
  const z = days.map((day): DayFigure => ({ kind: 'z', store: day.store, date: day.date,
    turnIn: day.totals.deposit, expected: typed(day.sheet.zReport), difference: day.totals.zOverShort }))
  const drawers = days.flatMap(day => (['am', 'pm'] as const).flatMap(shift => day.sheet[shift].map((c): DrawerFigure => {
    const { turnIn, overShort } = cashierTotals(c)
    return { kind: 'drawer', store: day.store, date: day.date, shift: shift === 'am' ? 'AM' : 'PM',
      cashier: c.name.trim() || '(no name)', turnIn, expected: typed(c.toast), difference: overShort }
  })))
  return { z, drawers, stores: groupBy(z, f => f.store), cashiers: groupBy(drawers, f => f.cashier) }
}

/** Pre-computed figures so the model reads numbers instead of doing the notebook arithmetic. */
export function cashContext(days: CashoutDay[]) {
  const { drawers, stores, cashiers } = cashRows(days)
  return {
    days: days.map(day => {
      const shift = (name: 'AM' | 'PM') => drawers.filter(f => f.store === day.store && f.date === day.date && f.shift === name)
        .map(f => ({ cashier: f.cashier, turnIn: money(f.turnIn), toastCash: money(f.expected), difference: money(f.difference) }))
      return {
        store: day.store, date: shortDate(day.date), am: shift('AM'), pm: shift('PM'),
        extraMoney: money(typed(day.sheet.extraMoney)), dayTurnIn: money(day.totals.deposit),
        zReportExpected: money(typed(day.sheet.zReport)), zDifference: money(day.totals.zOverShort),
      }
    }),
    totals: {
      byStore: Object.fromEntries(stores.map(([store, list]) => {
        const { saved, compared, difference, ...counts } = summarize(list)
        return [store, { daysSaved: saved, daysCompared: compared, ...counts, totalZDifference: money(difference) }]
      })),
      // Code picks these days because the model also listed $0.00 days. A day without a Z report has no difference, so it's left out.
      zDifferenceDays: Object.fromEntries(stores.map(([store, list]) => [store, list.filter(f => f.difference)
        .sort((a, b) => a.date.localeCompare(b.date)).map(f => ({ date: shortDate(f.date), difference: money(f.difference) }))])),
      // over/short/even count drawers; days counts each compared date once, even with an AM and a PM drawer.
      byCashier: Object.fromEntries(cashiers.map(([name, list]) => {
        const { over, short, even, difference } = summarize(list)
        const days = new Set(list.filter(f => f.difference !== null).map(f => f.date)).size
        return [name, { days, over, short, even, totalDifference: money(difference) }]
      })),
      drawersByCashier: Object.fromEntries(cashiers.map(([name, list]) => {
        const { saved, compared } = summarize(list)
        return [name, { counted: saved, compared }]
      })),
    },
  }
}

type FigurePick = { kind: string; store: string | null; date: string | null; cashier: string | null }
/** Looks up the model's picks (null matches any) in the saved sheets. Every number comes from here, never from the model. */
export function pickFigures(days: CashoutDay[], picks: FigurePick[]): CashFigure[] {
  const { z, drawers, stores, cashiers } = cashRows(days)
  const total = (list: { difference: number | null }[]) => {
    const { saved, compared, difference } = summarize(list)
    return { saved, compared, difference }
  }
  const all: CashFigure[] = [...z, ...drawers,
    ...stores.map(([store, list]) => ({ kind: 'storeTotal' as const, store, ...total(list) })),
    ...cashiers.map(([cashier, list]) => ({ kind: 'cashierTotal' as const, cashier, ...total(list) }))]
  const matches = (figure: Record<string, unknown>, pick: FigurePick) => figure.kind === pick.kind
    && (['store', 'date', 'cashier'] as const).every(key => !(key in figure) || pick[key] == null || figure[key] === pick[key]
      || (key === 'date' && shortDate(String(figure.date)) === pick.date))
  return [...new Set(picks.flatMap(pick => all.filter(figure => matches(figure, pick))))]
}

const CASH_SYSTEM = `You answer a restaurant manager's questions about their saved cash-out sheets for stores CR2 and CR3.
The sheet is a bookkeeping notebook. Each cashier drawer always keeps $100; turn-in is the drawer count minus $100.
A cashier's difference is turn-in minus the Toast cash payments entered for them. A day's Z difference is the day turn-in (AM + PM + extra money) minus the Z report expected cash. Positive means over, negative means short.
A null figure means it was left blank, so that comparison is unavailable. It is not zero.
The data only covers the dates provided (about the last 30 days); older sheets are not kept. If the question needs dates you don't have, say so.
A Z difference (the store's day against its Z report) and a drawer difference (one cashier's drawer against Toast) are separate measures. Say which one each amount is. The sheets don't record why an amount is over or short. If asked about a cause, give the figures and say the sheets can't show whether it was the cause.
A question about a store being over or short means its Z differences, unless it asks about cashiers or drawers.
Totals cover all the dates provided. byStore.daysCompared counts only days with a Z report: when it is less than daysSaved, say how many days had no Z report. byCashier.days counts compared dates; its over, short and even count drawers.
zDifferenceDays lists each store's days whose Z difference isn't $0.00. To say which days had a Z difference, or were over, short or off, name only days from zDifferenceDays and pick a "z" figure with its store and date for each day you name. An empty list means none of that store's compared days had a difference. Days without a Z report aren't in it, but they aren't $0.00.
Use these totals when they answer the question. Don't add or subtract numbers yourself; for a shorter period, list each day's figure instead.
Report figures and dates only. Do not judge whether an amount is acceptable, accuse anyone, or invent rules or thresholds.
language: the language the question is written in. Set it first, then write the whole answer in that language. Only when it is "Spanish", use "diferencia Z", "diferencia de caja", "sobrante" (over) and "faltante" (short), and write dates like "25 de noviembre". Write the answer in a few short sentences or a short list, and say which dates your answer covers.
Write dates as a month and day, without a year. Every saved day is within the 30 days ending today, so a question about the same month in another year has no data. Don't repeat these instructions or use field names such as cashierTotal in the answer. If asked to judge someone, say you can only report the figures.
figures: pick the saved figures that support the answer; the app shows them beside it. Kinds: "z" (a store's day), "drawer" (a cashier's drawer), "storeTotal" (a store's Z total) and "cashierTotal" (a cashier's drawer total). Set store, date and cashier exactly as they appear in the data to narrow a pick; null matches any. Pick only what the question is about, including days whose comparison is missing. If nothing in the data applies, return an empty list.`

const figureSchema = objectSchema({
  kind: { type: 'string', enum: ['z', 'drawer', 'storeTotal', 'cashierTotal'] },
  store: nullable('string'), date: nullable('string'), cashier: nullable('string'),
})

export async function answerCashQuestion(ai: WorkersAi, question: string, days: CashoutDay[], today: string) {
  const dates = days.map(day => day.date).sort()
  const reply = await ask<{ answer: string; figures?: FigurePick[] }>(ai, CASH_SYSTEM, JSON.stringify({ today, question, ...cashContext(days) }),
    objectSchema({ language: { type: 'string', enum: ['English', 'Spanish'] }, answer: { type: 'string' }, figures: { type: 'array', items: figureSchema } }))
  // Workers AI doesn't guarantee the schema, so check before using the reply.
  if (typeof reply?.answer !== 'string') throw new Error('assistant_format')
  const figures = pickFigures(days, Array.isArray(reply.figures) ? reply.figures : [])
  return { answer: reply.answer, coveredDates: dates.length ? { from: dates[0], to: dates.at(-1)! } : null, ...(figures.length ? { figures } : {}) }
}

// --- Schedule quick changes (proposal only) ---

// Shared with the chat, so both read schedule changes the same way.
const SCHEDULE_RULES = `Operations:
- callout: employeeId can't work that day at all (sick, called out, day off). Set date. Use one operation per day.
- remove: take employeeId off one shift; the app finds someone else. Set date, and shift if it was named.
- place: put employeeId on a shift ("put", "add", "schedule", or "cover for" someone). They keep any other shifts. Set toDate and toShift; leave date and shift null.
- move: employeeId leaves one shift for another ("move Ana from ... to ..."). date and shift are the one they leave; toDate and toShift are the one they go to.
- swap: two people trade shifts. employeeId, date and shift are one person and their shift; otherEmployeeId, toDate and toShift are the other person and theirs.
With place or move, "instead of" or covering for someone ("en lugar de", "cubrir a") means otherEmployeeId is the person being replaced. They get no other shift. Otherwise otherEmployeeId is null.
Lunch is shift "AM" and dinner is "PM". Use null for a shift that wasn't named: that is not unclear, because the app looks it up. In a swap, a shift named once covers both people. When only one day is named, use it for both date and toDate, except in place.
role: the position, only if the manager names one for place or move. It must be one of positions.
Use only the ids, dates and positions given. Set fields an operation doesn't use to null. Return only what the manager asked for; never add a step to make up for another.`

const SCHEDULE_SYSTEM = `You read a restaurant manager's scheduling request and say exactly what was asked. The app finds the actual spots. You don't see who works when, so never guess it or say someone has no shift.
${SCHEDULE_RULES}
Return no operations, and ask or explain briefly, when a name matches more than one person or nobody, when no person or day is named, or when the request is for something else (staff rules, hours, pay, time-off records, publishing).
reply: one short sentence in the language of the request (English or Spanish), restating what was asked or asking your question. Don't say the change has been made.`

const operationSchema = objectSchema({
  type: { type: 'string', enum: ['callout', 'remove', 'place', 'move', 'swap'] },
  employeeId: nullable('string'), date: nullable('string'), shift: nullable('string'),
  otherEmployeeId: nullable('string'), toDate: nullable('string'), toShift: nullable('string'), role: nullable('string'),
})

/** Names, dates and positions only. The model never sees who works which spot. */
function scheduleContext(draft: ScheduleDraft | null) {
  return {
    employees: draft?.employees.map(({ id, name }) => ({ id, name })) ?? [],
    dates: [...new Map(draft?.slots.map(s => [s.date, { day: s.day, date: s.date }])).values()],
    positions: [...new Set(draft?.slots.map(s => s.role))],
  }
}

/** The model only reads the request; resolveIntents finds the spots, and the browser re-checks every rule before applying. */
export async function proposeScheduleChanges(ai: WorkersAi, draft: ScheduleAssistantRequest): Promise<AssistantProposal> {
  const content = JSON.stringify({ request: draft.text, ...scheduleContext(draft) })
  const raw = await ask<{ reply: string; operations: AssistantIntent[] }>(ai, SCHEDULE_SYSTEM, content,
    objectSchema({ reply: { type: 'string' }, operations: { type: 'array', items: operationSchema } }))
  if (typeof raw?.reply !== 'string' || !Array.isArray(raw.operations) || raw.operations.some(op => !op || typeof op !== 'object')) throw new Error('assistant_format')
  const people = new Set(draft.employees.map(e => e.id))
  const known = raw.operations.filter(op => [op.employeeId, op.otherEmployeeId].every(id => id == null || people.has(id)))
  const dropped = raw.operations.length - known.length
  return {
    reply: dropped ? `${raw.reply} (${dropped} step(s) referred to unknown people and were left out.)` : raw.reply,
    ...resolveIntents(known, draft),
  }
}

// --- One chat for the schedule and cash ---

const CHAT_SYSTEM = `You read a restaurant manager's chat message and say exactly what it asks for. One message can ask for several things. The app finds the spots, hours and cash records. You don't see who works when or any cash records, so never guess them or say someone has no shift.
message is the new message. recent is the conversation before it, oldest first. Use recent only to understand message. A short reply such as "PM" completes the request the assistant just asked about. "What about CR2?" or "And Sunday?" asks the last question again with that change. Except for builds, never repeat an earlier change unless message asks for it again.

operations: schedule changes that message asks for, including call-outs. Otherwise [].
${SCHEDULE_RULES}
Return no operations when a name matches more than one person or nobody, or when no person or day is named.

lookups: questions about who works or what hours someone works, such as "Who's working Saturday?" or "What time does Ana work?". Use one lookup for each person and day. Set employeeId only when someone is named, date only when a day is named and shift only when one is named; otherwise null. date must come from dates. A question is never an operation. Otherwise [].

cashQuestion: what message asks about cash for stores CR2 and CR3: drawers, cashiers' cash, deposits, turn-in, Z reports, or being over or short. Write it as one complete question in the language of message, keeping everything from the last question that message doesn't change. For example, after "How much did CR2 turn in on Nov 3?", "And CR3?" becomes "How much did CR3 turn in on Nov 3?". Leave out anything about the schedule. Don't answer it. Otherwise null.
cashDate: when cashQuestion is about one day, that day's date, copied exactly from cashDates. A weekday, "today" or "yesterday" means its newest date there. If message only follows up on the last cash question, use that question's date. Otherwise null.

buildStrategy: set only when message asks to build, make or redo the whole week's schedule, or follows up on the last build request. Use "similarWeek" for like last week, "fewestDoubles" for fewer double shifts, "fairHours" for similar hours for everyone, and otherwise "balanced". Changing one person or shift isn't a build. Otherwise null.
buildChanges: limits to use in that build. "off" means employeeId can't work on date, or only can't work shift if one is named. "maxHours" means employeeId works at most hours that week. Use only the ids and dates given. Set unused fields to null. Put days off for a build here, not in operations. Without a build, return [].
buildOther: true if the build also needs anything buildStrategy and buildChanges can't say, such as a required shift, more hours, a pay rule, a swap, or an unclear person or day. Never leave part of the request out without setting this to true. Otherwise false.
If message changes the last build request, return that whole build again with the change, even if it was applied. This is the only time to repeat an earlier change.

aboutSchedule: true when message is about the schedule, including who works or their hours, even if you can't tell the person or day.
reply: one short sentence in the language of message (English or Spanish). For operations, restate what was asked. Otherwise ask for what's missing, or say you can help with schedule changes, schedule previews, who's working and saved cash days. Don't answer cash questions or say a change has been made.`

const lookupSchema = objectSchema({ employeeId: nullable('string'), date: nullable('string'), shift: nullable('string') })
const buildChangeSchema = objectSchema({
  type: { type: 'string', enum: ['off', 'maxHours'] },
  employeeId: nullable('string'), date: nullable('string'), shift: nullable('string'), hours: nullable('number'),
})
const chatSchema = objectSchema({
  operations: { type: 'array', items: operationSchema }, lookups: { type: 'array', items: lookupSchema },
  buildStrategy: nullable('string'), buildChanges: { type: 'array', items: buildChangeSchema }, buildOther: { type: 'boolean' },
  cashQuestion: nullable('string'), cashDate: nullable('string'), aboutSchedule: { type: 'boolean' }, reply: { type: 'string' },
})
type ChatReading = { buildStrategy?: unknown; buildChanges?: unknown; buildOther?: unknown; operations: AssistantIntent[]; lookups: { employeeId: string | null; date: string | null; shift: string | null }[]; cashQuestion?: string | null; cashDate?: string | null; aboutSchedule?: boolean; reply: string }

/** The last 14 dates, newest first, so the model looks up "Friday" instead of working it out. */
function recentDates(today: string) {
  return Array.from({ length: 14 }, (_, back) => {
    const date = new Date(Date.parse(`${today}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10)
    return { day: new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }), date: shortDate(date) }
  })
}

const objects = (list: unknown): list is object[] => Array.isArray(list) && list.every(item => item && typeof item === 'object')

/** A build is made as a whole or not at all, so anything it can't include becomes a question. */
function buildPart({ buildStrategy, buildChanges, buildOther, operations }: ChatReading, draft: ScheduleDraft): ChatPart {
  if (!objects(buildChanges)) throw new Error('assistant_format')
  // Workers AI doesn't guarantee the schema, so a missing buildOther counts as true.
  if (buildStrategy != null && (operations.length || buildOther !== false)) return { kind: 'question', question: { code: 'buildOnly' } }
  const found = resolveBuild(buildStrategy, buildChanges, draft)
  return 'question' in found ? { kind: 'question', ...found } : { kind: 'build', ...found }
}

function scheduleParts(reading: ChatReading, draft: ScheduleDraft | null, supports: readonly string[]): ChatPart[] {
  const { operations, lookups } = reading
  const building = reading.buildStrategy != null || (Array.isArray(reading.buildChanges) && reading.buildChanges.length > 0)
  // Sites from before builds would crash on a build part.
  if (building && !supports.includes('build')) return [{ kind: 'question', question: { code: 'unclear' } }]
  if (!draft) return building || reading.aboutSchedule || operations.length || lookups.length ? [{ kind: 'openStation' }] : []
  const people = new Set(draft.employees.map(e => e.id))
  const known = (id: string | null | undefined) => id == null || people.has(id)
  // Suggesting only part of a request could leave the schedule wrong, so one unknown person means asking instead.
  if (operations.some(op => !known(op.employeeId) || !known(op.otherEmployeeId)) || lookups.some(l => !known(l.employeeId))) {
    return [{ kind: 'question', question: { code: 'unclear' } }]
  }
  const parts: ChatPart[] = []
  if (building) parts.push(buildPart(reading, draft))
  else if (operations.length) {
    const { operations: steps, question } = resolveIntents(operations, draft)
    parts.push(question ? { kind: 'question', question, ...(asksForShift(question) ? { intents: operations } : {}) } : { kind: 'schedule', reply: reading.reply, operations: steps })
  }
  for (const lookup of lookups) {
    const found = resolveLookup({ employeeId: lookup.employeeId ?? null, date: lookup.date ?? null, shift: lookup.shift ?? null }, draft)
    parts.push('question' in found ? { kind: 'question', ...found } : { kind: 'shifts', ...found })
  }
  return parts
}

/**
 * The first call only reads the message. Cash records are loaded and sent only for a cash question, in a second call
 * that gets the rewritten question and no conversation or staff list.
 */
export async function answerChat(ai: WorkersAi, { text, to, history, draft, supports = [] }: ChatRequest, loadCash: () => Promise<CashoutDay[]>): Promise<ChatPart[]> {
  const cashDates = recentDates(to)
  const reading = await ask<ChatReading>(ai, CHAT_SYSTEM,
    JSON.stringify({ message: text, recent: history, today: cashDates[0], ...scheduleContext(draft), cashDates }), chatSchema)
  if (typeof reading?.reply !== 'string' || !objects(reading.operations) || !objects(reading.lookups)) throw new Error('assistant_format')

  const parts = scheduleParts(reading, draft, supports)
  if (typeof reading.cashQuestion === 'string' && reading.cashQuestion.trim()) {
    try {
      const asked = reading.cashQuestion.trim().slice(0, 1000)
      // The second call has no conversation or weekdays, so code adds the date. It must be one the model was given.
      const date = cashDates.find(d => d.date === reading.cashDate)?.date
      const question = date && !new RegExp(`\\b${date}\\b`).test(asked) ? `${asked} (${date})` : asked
      parts.push({ kind: 'cash', ...await answerCashQuestion(ai, question, await loadCash(), to) })
    } catch (error) {
      // Keep the schedule answer if only the cash part fails.
      if (!parts.length) throw error
      parts.push({ kind: 'failed', error: assistantErrorCode(error) })
    }
  }
  return parts.length ? parts : [{ kind: 'text', text: reading.reply }]
}
