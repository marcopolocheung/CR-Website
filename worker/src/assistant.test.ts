import assert from 'node:assert/strict'
import test from 'node:test'
import handler, { validateCashoutBody } from './index'
import { DENOMINATIONS } from '../../src/lib/cashout'

function mockEnv(apiKey: string | undefined = 'sk-test') {
  const data = new Map<string, string>()
  return {
    data,
    SCHEDULES: {
      async get(key: string) { return data.get(key) ?? null },
      async put(key: string, value: string) { data.set(key, value) },
      async delete(key: string) { data.delete(key) },
      async list() { return { keys: [], list_complete: true } },
    },
    SCHEDULE_WRITE_TOKEN: 'manager-token',
    WORKERS_AI_TOKEN: apiKey,
    WORKERS_AI_ACCOUNT_ID: 'account-1',
  }
}
const post = (path: string, body: unknown, token = 'manager-token') => new Request(`https://api.test${path}`, {
  method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
})

/** Replaces the Workers AI API with a canned reply and records what was sent. */
async function withWorkersAI<T>(reply: unknown, run: (sent: Record<string, unknown>[]) => Promise<T>, finish = 'stop') {
  const sent: Record<string, unknown>[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    assert.equal(String(url), 'https://api.cloudflare.com/client/v4/accounts/account-1/ai/v1/chat/completions')
    assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer sk-test')
    sent.push(JSON.parse(String(init?.body)))
    return new Response(JSON.stringify({ choices: [{ index: 0, finish_reason: finish, message: { role: 'assistant', content: JSON.stringify(reply) } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } })
  }) as typeof fetch
  try { return await run(sent) } finally { globalThis.fetch = realFetch }
}

const counts = (dollars: number) => DENOMINATIONS.map(d => (d === 100 ? dollars : 0))
const draft = {
  text: 'Ana called out Friday', weekStart: '2026-11-22',
  employees: [{ id: 'e1', name: 'Ana', roles: ['server'], active: true }, { id: 'e2', name: 'Kevin', roles: ['server'], active: true }],
  slots: [{ id: 's1', day: 'Friday', period: 'AM', role: 'server', label: 'Server', start: 660, end: 960, required: true, date: '2026-11-27' }],
  assignments: [{ slotId: 's1', employeeId: 'e1' }],
}

test('assistant routes need the manager code, a configured key and a valid body', async () => {
  const env = mockEnv()
  assert.equal((await handler.fetch(post('/api/assistant/cash', { question: 'hi', to: '2026-11-27' }, 'wrong'), env)).status, 401)
  assert.equal((await handler.fetch(post('/api/assistant/cash', { question: 'hi', to: '2026-11-27' }), mockEnv(''))).status, 503)
  assert.equal((await handler.fetch(post('/api/assistant/cash', { question: '', to: '2026-11-27' }), env)).status, 400)
  assert.equal((await handler.fetch(post('/api/assistant/cash', { question: 'hi', to: 'today' }), env)).status, 400)
  assert.equal((await handler.fetch(post('/api/assistant/schedule', { ...draft, weekStart: 'x' }), env)).status, 400)
})

test('cash questions send computed figures, never raw counts, and report covered dates', async () => {
  const env = mockEnv()
  const save = (store: string, date: string, sheet: unknown) => {
    const valid = validateCashoutBody({ sheet })!
    env.data.set(`cashout:${store}:${date}`, JSON.stringify({ v: 1, store, date, ...valid, updatedAt: `${date}T23:00:00.000Z` }))
  }
  save('CR3', '2026-11-26', { am: [{ name: 'Lee', counts: counts(300), toast: '205' }], pm: [], zReport: '' })
  save('CR2', '2026-11-20', { am: [{ name: 'Sam', counts: counts(250), toast: '' }], pm: [], zReport: '150' })
  await withWorkersAI({ answer: 'CR3 was short $5.00 on Nov 26.' }, async sent => {
    const response = await handler.fetch(post('/api/assistant/cash', { question: 'How was CR3?', to: '2026-11-27' }), env)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { answer: 'CR3 was short $5.00 on Nov 26.', coveredDates: { from: '2026-11-20', to: '2026-11-26' } })
    const body = sent[0] as { model: string; response_format: { type: string }; messages: { role: string; content: string }[] }
    assert.equal(body.model, '@cf/meta/llama-3.3-70b-instruct-fp8-fast')
    assert.equal(body.response_format.type, 'json_schema')
    assert.deepEqual(body.messages.map(m => m.role), ['system', 'user'])
    const context = JSON.parse(body.messages[1].content)
    assert(!body.messages[1].content.includes('counts'))
    const lee = context.days.find((d: { store: string }) => d.store === 'CR3').am[0]
    assert.deepEqual(lee, { cashier: 'Lee', turnIn: '$200.00', toastCash: '$205.00', difference: '-$5.00' })
    const cr2 = context.days.find((d: { store: string }) => d.store === 'CR2')
    assert.equal(cr2.am[0].toastCash, null)
    assert.equal(cr2.am[0].difference, null)
    assert.equal(cr2.zDifference, '$0.00')
    assert.deepEqual(context.totals.byCashier.Lee, { days: 1, over: 0, short: 1, even: 0, totalDifference: '-$5.00' })
  })
})

test('schedule proposals drop steps with unknown ids and blocked replies become 502', async () => {
  const env = mockEnv()
  const reply = { reply: 'Took Ana off Friday.', operations: [
    { type: 'callout', employeeId: 'e1', date: '2026-11-27', slotId: null, fromSlotId: null },
    { type: 'place', employeeId: 'ghost', slotId: 's1', fromSlotId: null, date: null },
  ] }
  await withWorkersAI(reply, async () => {
    const response = await handler.fetch(post('/api/assistant/schedule', draft), env)
    assert.equal(response.status, 200)
    const body = await response.json() as { reply: string; operations: unknown[] }
    assert.deepEqual(body.operations, [{ type: 'callout', employeeId: 'e1', date: '2026-11-27' }])
    assert.match(body.reply, /1 step\(s\)/)
  })
  await withWorkersAI({}, async () => {
    assert.equal((await handler.fetch(post('/api/assistant/schedule', draft), env)).status, 502)
  }, 'content_filter')
})

test('assistant calls have their own hourly budget', async () => {
  const env = mockEnv()
  await withWorkersAI({ answer: 'ok' }, async () => {
    for (let i = 0; i < 30; i++) assert.equal((await handler.fetch(post('/api/assistant/cash', { question: 'q', to: '2026-11-27' }), env)).status, 200)
    assert.equal((await handler.fetch(post('/api/assistant/cash', { question: 'q', to: '2026-11-27' }), env)).status, 429)
  })
})

/** CR3: Nov 20 has a Z report and Lee on both shifts; Nov 26 has no Z report. CR2: Sam's Toast figure is blank. */
function saveCashDays(env: ReturnType<typeof mockEnv>) {
  const save = (store: string, date: string, sheet: unknown) => env.data.set(`cashout:${store}:${date}`,
    JSON.stringify({ v: 1, store, date, ...validateCashoutBody({ sheet })!, updatedAt: `${date}T23:00:00.000Z` }))
  save('CR3', '2026-11-20', { am: [{ name: 'Lee', counts: counts(300), toast: '205' }], pm: [{ name: 'Lee', counts: counts(400), toast: '300' }], zReport: '505' })
  save('CR3', '2026-11-26', { am: [{ name: 'Lee', counts: counts(250), toast: '152' }], pm: [], zReport: '' })
  save('CR2', '2026-11-25', { am: [{ name: 'Sam', counts: counts(250), toast: '' }], pm: [], zReport: '' })
}
const ask = (env: ReturnType<typeof mockEnv>) => handler.fetch(post('/api/assistant/cash', { question: 'How short?', to: '2026-11-27' }), env)

test('cash totals count only compared days, one date once, and keep missing comparisons blank', async () => {
  const env = mockEnv()
  saveCashDays(env)
  await withWorkersAI({ answer: 'ok', figures: [] }, async sent => {
    assert.equal((await ask(env)).status, 200)
    const { totals } = JSON.parse((sent[0] as { messages: { content: string }[] }).messages[1].content)
    assert.deepEqual(totals.byStore.CR3, { daysSaved: 2, daysCompared: 1, over: 0, short: 1, even: 0, totalZDifference: '-$5.00' })
    assert.deepEqual(totals.byStore.CR2, { daysSaved: 1, daysCompared: 0, over: 0, short: 0, even: 0, totalZDifference: null })
    // Three drawers over two dates: AM and PM on Nov 20 are one day.
    assert.deepEqual(totals.byCashier.Lee, { days: 2, over: 0, short: 2, even: 1, totalDifference: '-$7.00' })
    assert.deepEqual(totals.byCashier.Sam, { days: 0, over: 0, short: 0, even: 0, totalDifference: null })
    assert.deepEqual(totals.drawersByCashier, { Sam: { counted: 1, compared: 0 }, Lee: { counted: 3, compared: 3 } })
  })
})

test('code lists the days with a Z difference, leaving out $0.00 days and days with no Z report', async () => {
  const env = mockEnv()
  const save = (store: string, date: string, zReport: string) => env.data.set(`cashout:${store}:${date}`, JSON.stringify({ v: 1, store, date,
    ...validateCashoutBody({ sheet: { am: [{ name: 'Lee', counts: counts(300), toast: '' }], pm: [], zReport } })!, updatedAt: `${date}T23:00:00.000Z` }))
  // Each day's turn-in is $200.00. They're saved out of order.
  save('CR3', '2026-11-26', '205'); save('CR3', '2026-11-20', '190.50'); save('CR3', '2026-11-24', '200'); save('CR3', '2026-11-25', '')
  save('CR2', '2026-11-24', '200'); save('CR2', '2026-11-25', '')
  await withWorkersAI({ answer: 'ok', figures: [] }, async sent => {
    assert.equal((await ask(env)).status, 200)
    const { totals } = JSON.parse((sent[0] as { messages: { content: string }[] }).messages[1].content)
    assert.deepEqual(totals.zDifferenceDays, {
      CR3: [{ date: 'Nov 20', difference: '$9.50' }, { date: 'Nov 26', difference: '-$5.00' }],
      CR2: [],
    })
  })
})

test('cash figures come from the saved sheets for the records the model picks', async () => {
  const env = mockEnv()
  saveCashDays(env)
  const pick = (kind: string, store: string | null, date: string | null, cashier: string | null) => ({ kind, store, date, cashier })
  const reply = { answer: 'CR3 was short $999.', figures: [
    pick('z', 'CR3', null, null), pick('z', 'CR3', '2026-11-20', null), // the second repeats a row already picked
    pick('drawer', null, '2026-11-26', 'Lee'), pick('storeTotal', 'CR3', null, null), pick('cashierTotal', null, null, 'Sam'),
    pick('z', 'CR9', null, null), pick('drawer', null, null, 'Nobody'), pick('invented', null, null, null),
  ] }
  await withWorkersAI(reply, async () => {
    const { figures } = await (await ask(env)).json() as { figures: unknown[] }
    const byDate = (a: unknown, b: unknown) => JSON.stringify(a).localeCompare(JSON.stringify(b))
    assert.deepEqual([...figures].sort(byDate), [
      { kind: 'z', store: 'CR3', date: '2026-11-20', turnIn: 50000, expected: 50500, difference: -500 },
      { kind: 'z', store: 'CR3', date: '2026-11-26', turnIn: 15000, expected: null, difference: null },
      { kind: 'drawer', store: 'CR3', date: '2026-11-26', shift: 'AM', cashier: 'Lee', turnIn: 15000, expected: 15200, difference: -200 },
      { kind: 'storeTotal', store: 'CR3', saved: 2, compared: 1, difference: -500 },
      { kind: 'cashierTotal', cashier: 'Sam', saved: 1, compared: 0, difference: null },
    ].sort(byDate))
  })
})

test('quota, busy and other AI failures are reported separately', async () => {
  const env = mockEnv()
  const realFetch = globalThis.fetch
  const failWith = async (respond: () => Response) => {
    globalThis.fetch = (async () => respond()) as typeof fetch
    const response = await ask(env)
    return [response.status, (await response.json() as { error: string }).error]
  }
  try {
    assert.deepEqual(await failWith(() => new Response('{}', { status: 429 })), [502, 'assistant_quota'])
    assert.deepEqual(await failWith(() => new Response('{}', { status: 503 })), [502, 'assistant_busy'])
    assert.deepEqual(await failWith(() => { throw new DOMException('timed out', 'TimeoutError') }), [502, 'assistant_busy'])
    assert.deepEqual(await failWith(() => new Response('{}', { status: 400 })), [502, 'assistant_failed'])
  } finally { globalThis.fetch = realFetch }
})

test('the model reads the request without seeing who works which spot', async () => {
  const env = mockEnv()
  const reply = { reply: 'Swap Ana and Kevin.', operations: [
    { type: 'swap', employeeId: 'e1', date: '2026-11-27', shift: null, otherEmployeeId: 'e2', toDate: null, toShift: null, role: null },
  ] }
  const twoSpots = { ...draft, slots: [...draft.slots, { ...draft.slots[0], id: 's2', period: 'PM', start: 960, end: 1320 }],
    assignments: [...draft.assignments, { slotId: 's2', employeeId: 'e2' }] }
  await withWorkersAI(reply, async sent => {
    const body = await (await handler.fetch(post('/api/assistant/schedule', twoSpots), env)).json() as { operations: unknown[]; question?: unknown }
    assert.deepEqual(body.operations, [{ type: 'swap', slotId: 's1', otherSlotId: 's2' }])
    assert.equal(body.question, undefined)
    const context = JSON.parse((sent[0] as { messages: { content: string }[] }).messages[1].content)
    assert.deepEqual(context, {
      request: draft.text, employees: [{ id: 'e1', name: 'Ana' }, { id: 'e2', name: 'Kevin' }],
      dates: [{ day: 'Friday', date: '2026-11-27' }], positions: ['server'],
    })
  })
})

test('a request that does not match the draft returns a question and no steps', async () => {
  const env = mockEnv()
  const reply = { reply: 'Done.', operations: [{ type: 'remove', employeeId: 'e2', date: '2026-11-27', shift: 'AM' }] }
  await withWorkersAI(reply, async () => {
    const body = await (await handler.fetch(post('/api/assistant/schedule', draft), env)).json() as { operations: unknown[]; question: unknown }
    assert.deepEqual([body.operations, body.question], [[], { code: 'notWorking', employeeId: 'e2', date: '2026-11-27', shift: 'AM' }])
  })
})

test('saved days are sent without years, and picks in that form find the full saved date', async () => {
  const env = mockEnv()
  saveCashDays(env)
  await withWorkersAI({ language: 'English', answer: 'ok', figures: [{ kind: 'z', store: null, date: 'Nov 25', cashier: null }] }, async sent => {
    const { figures } = await (await ask(env)).json() as { figures: unknown[] }
    assert.deepEqual(figures, [{ kind: 'z', store: 'CR2', date: '2026-11-25', turnIn: 15000, expected: null, difference: null }])
    const context = JSON.parse((sent[0] as { messages: { content: string }[] }).messages[1].content)
    assert.deepEqual(context.days.map((d: { date: string }) => d.date).sort(), ['Nov 20', 'Nov 25', 'Nov 26'])
    assert.equal(context.today, '2026-11-27', 'today keeps its year, so another year can be told apart')
  })
})

test('the assistant stays off unless both Cloudflare values are set', async () => {
  for (const missing of [{ WORKERS_AI_TOKEN: '' }, { WORKERS_AI_ACCOUNT_ID: '' }]) {
    const env = { ...mockEnv(), ...missing }
    assert.equal((await handler.fetch(post('/api/assistant/schedule', draft), env)).status, 503)
    assert.equal((await handler.fetch(post('/api/assistant/cash', { question: 'hi', to: '2026-11-27' }), env)).status, 503)
  }
})

test("replies may be longer than Cloudflare's 256-token default, which would cut answers off", async () => {
  await withWorkersAI({ answer: 'ok' }, async sent => {
    assert.equal((await ask(mockEnv())).status, 200)
    assert((sent[0].max_tokens as number) >= 1000)
  })
})

test('a reply in the wrong format is an error, because Cloudflare does not guarantee the schema', async () => {
  const schedule = () => handler.fetch(post('/api/assistant/schedule', draft), mockEnv())
  const cases: [unknown, () => Promise<Response>][] = [
    [{ operations: [] }, schedule], [{ reply: 'ok' }, schedule], [{ reply: 'ok', operations: 'none' }, schedule], [{ reply: 'ok', operations: [null] }, schedule],
    [{ figures: [] }, () => ask(mockEnv())], [{ answer: 5, figures: [] }, () => ask(mockEnv())], [null, () => ask(mockEnv())],
  ]
  for (const [reply, send] of cases) await withWorkersAI(reply, async () => {
    const response = await send()
    assert.deepEqual([response.status, await response.json()], [502, { error: 'assistant_failed' }], JSON.stringify(reply))
  })
})

// --- One chat for schedule and cash ---

/** Answers each Workers AI call in turn (an error status instead of a reply fails that call) and records what was sent. */
async function withReplies<T>(replies: (Record<string, unknown> | number)[], run: (sent: { system: string; content: Record<string, any> }[]) => Promise<T>) {
  const sent: { system: string; content: Record<string, any> }[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const { messages } = JSON.parse(String(init?.body))
    const reply = replies[sent.length]
    sent.push({ system: messages[0].content, content: JSON.parse(messages[1].content) })
    assert.notEqual(reply, undefined, 'unexpected extra AI call')
    return typeof reply === 'number' ? new Response('{}', { status: reply })
      : new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(reply) } }] }), { status: 200 })
  }) as typeof fetch
  try { return await run(sent) } finally { globalThis.fetch = realFetch }
}
const { text: _text, ...openDraft } = draft
const chatBody = (text: string, extra: Record<string, unknown> = {}) => ({ text, to: '2026-11-28', history: [], draft: openDraft, ...extra })
const chat = async (env: ReturnType<typeof mockEnv>, body: unknown, token?: string) => {
  const response = await handler.fetch(post('/api/assistant/chat', body, token), env)
  return { status: response.status, body: await response.json() as { parts: Record<string, any>[]; error?: string } }
}
const read = (extra: Record<string, unknown> = {}) => ({ reply: 'OK.', operations: [], lookups: [], cashQuestion: null, cashDate: null, aboutSchedule: false, ...extra })
const callout = { type: 'callout', employeeId: 'e1', date: '2026-11-27', shift: null, otherEmployeeId: null, toDate: null, toShift: null, role: null }

test('chat needs the manager code, the AI keys and a valid message', async () => {
  const env = mockEnv()
  assert.equal((await chat(env, chatBody('hi'), 'wrong')).status, 401)
  assert.equal((await chat(mockEnv(''), chatBody('hi'))).status, 503)
  for (const bad of [chatBody(' '), chatBody('x'.repeat(501)), chatBody('hi', { to: 'today' }), chatBody('hi', { draft: { ...openDraft, weekStart: 'x' } }),
    chatBody('hi', { history: Array(7).fill({ from: 'manager', text: 'x' }) }), chatBody('hi', { history: [{ from: 'system', text: 'x' }] })]) {
    assert.equal((await chat(env, bad)).status, 400)
  }
})

test('a schedule message takes one AI call and never sends cash records or who works when', async () => {
  const env = mockEnv()
  saveCashDays(env)
  await withReplies([read({ reply: 'Ana is off Friday.', operations: [callout], aboutSchedule: true })], async sent => {
    const { status, body } = await chat(env, chatBody('Ana called out Friday'))
    assert.equal(status, 200)
    assert.deepEqual(body.parts, [{ kind: 'schedule', reply: 'Ana is off Friday.', operations: [{ type: 'callout', employeeId: 'e1', date: '2026-11-27' }] }])
    assert.equal(sent.length, 1)
    const { cashDates, ...rest } = sent[0].content
    assert.deepEqual(rest, { message: 'Ana called out Friday', recent: [], today: { day: 'Saturday', date: 'Nov 28' },
      employees: [{ id: 'e1', name: 'Ana' }, { id: 'e2', name: 'Kevin' }], dates: [{ day: 'Friday', date: '2026-11-27' }], positions: ['server'] })
    // Dates to look up, so the model never works out which date "Friday" was.
    assert.deepEqual(cashDates.slice(0, 3), [{ day: 'Saturday', date: 'Nov 28' }, { day: 'Friday', date: 'Nov 27' }, { day: 'Thursday', date: 'Nov 26' }])
    assert.equal(cashDates.length, 14)
  })
})

test('a cash message makes a second call with the rewritten question and the saved sheets only', async () => {
  const env = mockEnv()
  saveCashDays(env)
  const history = [{ from: 'manager', text: 'How was CR3 on Nov 26?' }, { from: 'assistant', text: 'CR3 had no Z report on Nov 26.' }]
  const replies = [read({ cashQuestion: 'How was CR2 on Nov 25?' }), { language: 'English', answer: 'CR2 had no Z report on Nov 25.', figures: [{ kind: 'z', store: 'CR2', date: 'Nov 25', cashier: null }] }]
  await withReplies(replies, async sent => {
    const { body } = await chat(env, chatBody('What about CR2?', { history }))
    assert.deepEqual(sent[0].content.recent, history)
    assert.equal(sent[1].content.question, 'How was CR2 on Nov 25?')
    assert.equal(sent[1].content.recent, undefined)
    assert.equal(sent[1].content.employees, undefined)
    assert.deepEqual(body.parts, [{ kind: 'cash', answer: 'CR2 had no Z report on Nov 25.', coveredDates: { from: '2026-11-20', to: '2026-11-26' },
      figures: [{ kind: 'z', store: 'CR2', date: '2026-11-25', turnIn: 15000, expected: null, difference: null }] }])
  })
})

test('code adds the picked date to a cash question, but only a real recent date that is missing', async () => {
  const env = mockEnv()
  saveCashDays(env)
  const asked = async (cashQuestion: string, cashDate: string | null) =>
    withReplies([read({ cashQuestion, cashDate }), { answer: 'ok', figures: [] }], async sent => {
      await chat(env, chatBody('x'))
      return sent[1].content.question
    })
  assert.equal(await asked("What was Friday's deposit?", 'Nov 27'), "What was Friday's deposit? (Nov 27)")
  assert.equal(await asked('What was the deposit on Nov 27?', 'Nov 27'), 'What was the deposit on Nov 27?')
  // "Nov 2" is not already there just because "Nov 27" is.
  assert.equal(await asked('How did Nov 20 compare?', 'Nov 27'), 'How did Nov 20 compare? (Nov 27)')
  assert.equal(await asked('How short was CR3?', null), 'How short was CR3?')
  assert.equal(await asked('How short was CR3?', 'Jan 1'), 'How short was CR3?')
})

test('one message can change the schedule, look up hours and ask about cash', async () => {
  const env = mockEnv()
  saveCashDays(env)
  const first = read({ reply: 'Ana is off Friday.', operations: [callout], lookups: [{ employeeId: null, date: '2026-11-27', shift: null }], cashQuestion: 'Was CR3 short?', aboutSchedule: true })
  await withReplies([first, { answer: 'CR3 was short.', figures: [] }], async () => {
    const { body } = await chat(env, chatBody('all three'))
    assert.deepEqual(body.parts.map(p => p.kind), ['schedule', 'shifts', 'cash'])
    assert.deepEqual(body.parts[1], { kind: 'shifts', date: '2026-11-27', slotIds: ['s1'] })
  })
  // If only the cash call fails, the schedule answer is still returned.
  await withReplies([first, 429], async () => {
    const { status, body } = await chat(env, chatBody('all three'))
    assert.equal(status, 200)
    assert.deepEqual(body.parts.map(p => p.kind), ['schedule', 'shifts', 'failed'])
    assert.equal(body.parts[2].error, 'assistant_quota')
  })
  await withReplies([503], async () => {
    const { status, body } = await chat(env, chatBody('hi'))
    assert.deepEqual([status, body.error], [502, 'assistant_busy'])
  })
})

test('with no station open, schedule requests ask for one and cash still works', async () => {
  const env = mockEnv()
  saveCashDays(env)
  await withReplies([read({ aboutSchedule: true, operations: [callout], cashQuestion: 'Was CR3 short?' }), { answer: 'Yes.', figures: [] }], async sent => {
    const { body } = await chat(env, chatBody('Ana called out. Was CR3 short?', { draft: null }))
    assert.deepEqual(body.parts.map(p => p.kind), ['openStation', 'cash'])
    assert.deepEqual([sent[0].content.employees, sent[0].content.dates], [[], []])
  })
})

test('unknown people, missing days and off-topic messages never become changes or guesses', async () => {
  const env = mockEnv()
  await withReplies([read({ reply: 'Swap them.', operations: [{ ...callout, employeeId: 'ghost' }], lookups: [{ employeeId: 'ghost', date: '2026-11-27', shift: null }], aboutSchedule: true })], async () => {
    const { body } = await chat(env, chatBody('x'))
    assert.deepEqual(body.parts, [{ kind: 'question', question: { code: 'unclear' } }])
  })
  await withReplies([read({ lookups: [{ employeeId: null, date: null, shift: null }], aboutSchedule: true })], async () => {
    assert.deepEqual((await chat(env, chatBody("Who's working?"))).body.parts, [{ kind: 'question', question: { code: 'needDay' } }])
  })
  await withReplies([read({ reply: 'I can help with the schedule and saved cash days.' })], async () => {
    assert.deepEqual((await chat(env, chatBody('Tell me a joke'))).body.parts, [{ kind: 'text', text: 'I can help with the schedule and saved cash days.' }])
  })
  await withReplies([{ reply: 'no lists' }], async () => {
    assert.equal((await chat(env, chatBody('x'))).status, 502)
  })
})

// --- Building the week ---

const buildBody = (text: string, extra: Record<string, unknown> = {}) => chatBody(text, { supports: ['build'], ...extra })
const build = (extra: Record<string, unknown> = {}) => read({ aboutSchedule: true, buildStrategy: 'similarWeek', buildOther: false, buildChanges: [
  { type: 'off', employeeId: 'e1', date: '2026-11-27', shift: null, hours: null }, { type: 'maxHours', employeeId: 'e2', date: null, shift: null, hours: 30 }], ...extra })
const buildPart = { kind: 'build', request: { strategy: 'similarWeek', changes: [
  { type: 'off', employeeId: 'e1', date: '2026-11-27', shift: null }, { type: 'maxHours', employeeId: 'e2', hours: 30 }] } }

test('a build takes one AI call, which only picks the strategy and changes', async () => {
  const env = mockEnv()
  saveCashDays(env)
  await withReplies([build()], async sent => {
    const { status, body } = await chat(env, buildBody('Like last week, Ana off Friday, Kevin at most 30'))
    assert.equal(status, 200)
    assert.deepEqual(body.parts, [buildPart])
    assert.equal(sent.length, 1)
    // The same data as any other schedule message: no assignments, and nothing about what the site supports.
    assert.deepEqual(Object.keys(sent[0].content).sort(), ['cashDates', 'dates', 'employees', 'message', 'positions', 'recent', 'today'])
    assert(!JSON.stringify(sent[0].content).includes('s1'))
  })
})

test('a build that asks for anything else is never made in part', async () => {
  const parts = async (reply: Record<string, unknown>, body: unknown = buildBody('x')) => withReplies([reply], async () => (await chat(mockEnv(), body)).body.parts)
  const asks = (code: string) => [{ kind: 'question', question: { code } }]
  assert.deepEqual(await parts(build({ operations: [callout] })), asks('buildOnly'))
  assert.deepEqual(await parts(build({ buildOther: true })), asks('buildOnly'))
  assert.deepEqual(await parts(build({ buildOther: undefined })), asks('buildOnly'))
  assert.deepEqual(await parts(build({ buildStrategy: null })), asks('unclear'))
  assert.deepEqual(await parts(build({ buildStrategy: 'cheapest' })), asks('unclear'))
  assert.deepEqual(await parts(build({ buildChanges: [{ type: 'off', employeeId: 'ghost', date: '2026-11-27', shift: null, hours: null }] })), asks('unclear'))
  assert.deepEqual(await parts(build(), buildBody('x', { draft: null })), [{ kind: 'openStation' }])
  assert.deepEqual(await parts(read({ buildStrategy: 'balanced', buildChanges: [], buildOther: false }), buildBody('x', { draft: null })), [{ kind: 'openStation' }])
})

test('a build reply without a usable list of changes is an error, not a build without them', async () => {
  for (const buildChanges of [undefined, null, 'none', ['off'], [null]]) {
    await withReplies([build({ buildChanges })], async () => assert.equal((await chat(mockEnv(), buildBody('x'))).status, 502, JSON.stringify(buildChanges)))
  }
})

test('sites from before builds get a question they can show', async () => {
  for (const supports of [undefined, [], ['something-newer']]) {
    await withReplies([build()], async () => {
      assert.deepEqual((await chat(mockEnv(), chatBody('x', supports ? { supports } : {}))).body.parts, [{ kind: 'question', question: { code: 'unclear' } }])
    })
  }
  // A newer site can list things this Worker doesn't know yet.
  await withReplies([build()], async () => assert.deepEqual((await chat(mockEnv(), buildBody('x', { supports: ['build', 'something-newer'] }))).body.parts, [buildPart]))
  // Replies without any build fields work as before.
  await withReplies([read({ reply: 'Ana is off Friday.', operations: [callout], aboutSchedule: true })], async () => {
    assert.deepEqual((await chat(mockEnv(), buildBody('x'))).body.parts.map(p => p.kind), ['schedule'])
  })
})

test('a build can come with a lookup and a cash question', async () => {
  const env = mockEnv()
  saveCashDays(env)
  const extra = { lookups: [{ employeeId: null, date: '2026-11-27', shift: null }], cashQuestion: 'Was CR3 short?' }
  await withReplies([build(extra), { answer: 'Yes.', figures: [] }], async sent => {
    assert.deepEqual((await chat(env, buildBody('all three'))).body.parts.map(p => p.kind), ['build', 'shifts', 'cash'])
    assert.equal(sent.length, 2)
  })
  // The other answers still come back when the build needs a question.
  await withReplies([build({ ...extra, buildOther: true }), { answer: 'Yes.', figures: [] }], async () => {
    assert.deepEqual((await chat(env, buildBody('all three'))).body.parts.map(p => p.kind), ['question', 'shifts', 'cash'])
  })
})

// --- Answering "AM or PM?" ---

test('only AM or PM questions about a change come with what is needed to answer them', async () => {
  const double = { ...openDraft, slots: [...openDraft.slots, { ...openDraft.slots[0], id: 's2', period: 'PM', start: 960, end: 1260 }],
    assignments: [...openDraft.assignments, { slotId: 's2', employeeId: 'e1' }] }
  const parts = async (reply: Record<string, unknown>) =>
    withReplies([read({ aboutSchedule: true, ...reply })], async () => (await chat(mockEnv(), buildBody('x', { draft: double }))).body.parts)
  const remove = { ...callout, type: 'remove' }
  const place = { ...callout, type: 'place', employeeId: 'e2', date: null, toDate: '2026-11-27' }
  assert.deepEqual(await parts({ operations: [remove] }),
    [{ kind: 'question', question: { code: 'whichShift', employeeId: 'e1', date: '2026-11-27', shift: null }, intents: [remove] }])
  assert.deepEqual(await parts({ operations: [place] }), [{ kind: 'question', question: { code: 'needShift', employeeId: 'e2', date: '2026-11-27' }, intents: [place] }])
  assert.deepEqual(await parts({ operations: [{ ...remove, employeeId: 'e2' }] }),
    [{ kind: 'question', question: { code: 'notWorking', employeeId: 'e2', date: '2026-11-27', shift: null } }])
  assert.deepEqual(await parts({ lookups: [{ employeeId: null, date: null, shift: null }] }), [{ kind: 'question', question: { code: 'needDay' } }])
})
