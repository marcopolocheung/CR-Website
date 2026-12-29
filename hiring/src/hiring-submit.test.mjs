import test from 'node:test'
import assert from 'node:assert/strict'
import { actions, boom, email, env, hireRow, makeHire, manager, MANAGER, newhire, objects, override, printed, refused, rows, SSN,
  submission, submitted, upload } from './test-setup.mjs'

test('submit saves both copies once; the same retry is ok and a different one is refused', async () => {
  const hire = await makeHire(), body = submission()
  assert.deepEqual(await (await newhire('/api/submit', hire.token, body)).json(), { ok: true })
  assert.deepEqual(await (await newhire('/api/submit', hire.token, body)).json(), { ok: true })
  await refused(newhire('/api/submit', hire.token, submission()), 410, 'link_invalid')
  assert.deepEqual(await objects(hire.id), [1, 1])
  assert.deepEqual(await actions(hire.id), ['create', 'submit'])
  assert.equal(email.sent.length, 1)
  const row = await hireRow(hire.id)
  assert.deepEqual([row.status, row.link_expires_at], ['ready', null])
})

test('concurrent submits and a revoke racing a submit save exactly once', async () => {
  const same = await makeHire(), body = submission()
  const retries = await Promise.all(Array.from({ length: 4 }, () => newhire('/api/submit', same.token, body)))
  assert.deepEqual(retries.map(response => response.status), [200, 200, 200, 200])
  const rival = await makeHire()
  const rivals = await Promise.all(Array.from({ length: 4 }, () => newhire('/api/submit', rival.token, submission())))
  assert.deepEqual(rivals.map(response => response.status).sort(), [200, 410, 410, 410])
  for (const { id } of [same, rival]) {
    assert.deepEqual(await objects(id), [1, 1])
    assert.deepEqual(await actions(id), ['create', 'submit'])
  }
  assert.equal(email.sent.length, 2)

  // Revoked after the link was checked but before the save.
  const late = await makeHire()
  const FILES = override(env.FILES, { put: async (...args) => { await manager('POST', `/api/hires/${late.id}/revoke`, {}); return env.FILES.put(...args) } })
  await refused(newhire('/api/submit', late.token, submission(), { use: { ...env, FILES } }), 410, 'link_invalid')
  assert.deepEqual(await objects(late.id), [0, 0])
  assert.deepEqual(await actions(late.id), ['create', 'revoke'])
  const raced = await makeHire()
  const [sent, revoked] = await Promise.all([newhire('/api/submit', raced.token, submission()), manager('POST', `/api/hires/${raced.id}/revoke`, {})])
  assert.deepEqual([sent.status, revoked.status].sort(), sent.status === 200 ? [200, 409] : [200, 410])
  assert.deepEqual(await objects(raced.id), sent.status === 200 ? [1, 1] : [0, 0])
})

test('a failed copy or database is not reported as saved, leaves nothing behind, and can be retried', async () => {
  const hire = await makeHire(), body = submission()
  for (const broken of [{ BACKUP: override(env.BACKUP, { put: boom }) }, { FILES: override(env.FILES, { put: boom }) }, { DB: override(env.DB, { batch: boom }) }]) {
    await refused(newhire('/api/submit', hire.token, body, { use: { ...env, ...broken } }), 503, 'unavailable')
    await refused(upload(hire.id, { use: { ...env, ...broken } }), 503, 'unavailable')
    assert.deepEqual(await objects(hire.id), [0, 0])
    assert.equal((await hireRow(hire.id)).status, 'waiting')
  }
  assert.equal(email.sent.length, 0)
  assert.equal((await newhire('/api/submit', hire.token, body)).status, 200)
})

test('a failed or unconfigured email is recorded and never fails the submission', async () => {
  const cases = [[env, () => new Response('', { status: 500 }), 'status 500'], [env, boom, 'no answer'], [{ ...env, RESEND_API_KEY: '' }, null, 'not configured']]
  for (const [use, answer, detail] of cases) {
    email.answer = answer
    const hire = await makeHire(), waiting = []
    assert.equal((await newhire('/api/submit', hire.token, submission(), { use, ctx: { waitUntil: work => waiting.push(work) } })).status, 200)
    assert.equal(waiting.length, 1)
    await Promise.all(waiting)
    assert.deepEqual((await rows("SELECT actor,detail FROM events WHERE hire_id=? AND action='notify_failed'", hire.id)), [{ actor: 'system', detail }])
    assert.equal((await hireRow(hire.id)).status, 'ready')
  }
})

test('the save and its notice are handed over before the answer, which does not wait for the email', { timeout: 20_000 }, async () => {
  const hire = await makeHire(), waiting = [], ctx = { waitUntil: work => waiting.push(work) }
  let handedOver, deliver
  email.answer = () => new Promise(resolve => { deliver = () => resolve(new Response('', { status: 500 })) })
  const FILES = override(env.FILES, { put: (...args) => { queueMicrotask(() => { handedOver ??= waiting.length }); return env.FILES.put(...args) } })
  const response = await newhire('/api/submit', hire.token, submission(), { use: { ...env, FILES }, ctx })
  assert.deepEqual([response.status, waiting.length, email.sent.length], [200, 1, 1])
  assert.equal(handedOver, 1)
  assert.deepEqual(await actions(hire.id), ['create', 'submit'])
  deliver()
  await waiting[0]
  assert.deepEqual(await actions(hire.id), ['create', 'submit', 'notify_failed'])

  const failing = await makeHire()
  await refused(newhire('/api/submit', failing.token, submission(), { use: { ...env, BACKUP: override(env.BACKUP, { put: boom }) }, ctx }), 503, 'unavailable')
  await waiting[1]
  assert.equal(email.sent.length, 1)
})

test('no SSN or link value in D1, the email, or the console; the email names nobody', async () => {
  const hire = await submitted()
  assert.equal(email.sent.length, 1)
  assert.deepEqual(JSON.parse(email.sent[0].body), { from: 'hiring@example.test', to: ['stef@example.test', 'hr@example.test'], subject: 'A new hire packet is ready', text: `Sign in to review it: ${MANAGER}` })
  assert.ok(email.sent[0].signal instanceof AbortSignal)
  const tables = (await rows("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")).map(row => row.name)
  assert.deepEqual(tables.sort(), ['events', 'files', 'hires'])
  let seen = JSON.stringify(email.sent) + printed.join('\n')
  for (const table of tables) { const found = await rows(`SELECT * FROM ${table}`); assert.ok(found.length); seen += JSON.stringify(found) }
  // The packet does hold it, so the scan below is looking for something real.
  const [{ object_key: key }] = await rows('SELECT object_key FROM files WHERE hire_id=?', hire.id)
  assert.ok((await (await env.FILES.get(key)).text()).includes(SSN))
  for (const secret of [SSN, SSN.replaceAll('-', ''), hire.token]) assert.ok(!seen.includes(secret))
  assert.ok(!key.includes('Z') && key.startsWith(`${hire.id}/`))
})
