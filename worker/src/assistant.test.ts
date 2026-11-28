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
