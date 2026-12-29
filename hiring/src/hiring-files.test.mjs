import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { actions, boom, bytesOf, env, hireRow, jiti, makeHire, manager, newhire, objects, override, PDF, refused, rows, scratch, submission,
  submitted, upload, uuid } from './test-setup.mjs'
const { MAX_UPLOAD, ORIENTATION } = await jiti.import('./contract.ts')
const { i9DisposalDate } = await jiti.import('./store.ts')
const noEvents = override(env.DB, { prepare: sql => { if (sql.startsWith('INSERT INTO events')) throw new Error('synthetic failure'); return env.DB.prepare(sql) } })

test('uploads: type comes from the contents, size is counted, and a repeat saves once', async () => {
  const hire = await makeHire(), JPG = bytesOf([0xff, 0xd8, 0xff, 0xe0, 1]), PNG = bytesOf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])
  for (const bytes of [bytesOf('<script>alert(1)</script>'), bytesOf('MZ'), bytesOf(' %PDF-1.7'), new Uint8Array(), bytesOf('PK\x03\x04')]) await refused(upload(hire.id, { bytes }), 415, 'bad_type')
  // No Content-Length: only counting while reading can catch this.
  let sent = 0
  const endless = new ReadableStream({ pull: controller => { sent += 1024 * 1024; controller.enqueue(sent === 1024 * 1024 ? bytesOf(PDF, new Uint8Array(1024 * 1024 - PDF.length)) : new Uint8Array(1024 * 1024)) } })
  await refused(upload(hire.id, { bytes: endless }), 413, 'too_large')
  assert.ok(sent <= MAX_UPLOAD + 3 * 1024 * 1024)
  await refused(manager('PUT', `/api/hires/${hire.id}/files?kind=packet`, PDF, { headers: { 'X-Operation-Id': uuid() } }), 400, 'invalid', ['kind'])
  await refused(manager('PUT', `/api/hires/${hire.id}/files?kind=w4`, PDF), 400, 'invalid', ['operationId'])
  assert.deepEqual(await objects(hire.id), [0, 0])

  const names = [['scan.exe', PDF, 'scan.pdf'], ['../../José "id".PNG', JPG, '.. .. José "id".jpg'], ['\u202egnp.x\r\n', PNG, 'gnp.png'], ['', PDF, 'id.pdf']]
  for (const [name, bytes, saved] of names) {
    const { file, error } = await (await upload(hire.id, { kind: 'id', name, bytes })).json()
    assert.deepEqual([file?.name, error], [saved, undefined])
    const response = await manager('GET', `/api/files/${file.id}`)
    assert.match(response.headers.get('Content-Disposition'), /^attachment; /)
    assert.equal(response.headers.get('Content-Type'), 'application/octet-stream')
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes)
  }
  for (const headers of [{ 'X-File-Name': '%E0%A4%A' }, {}]) {
    const response = await manager('PUT', `/api/hires/${hire.id}/files?kind=other&name=Private.pdf`, PDF, { headers: { 'X-Operation-Id': uuid(), ...headers } })
    assert.equal((await response.json()).file.name, 'other.pdf')
  }
  const operationId = uuid(), total = names.length + 3
  const copies = await Promise.all([1, 2, 3].map(async () => (await (await upload(hire.id, { operationId })).json()).file.id))
  assert.equal(new Set(copies).size, 1)
  assert.deepEqual(await objects(hire.id), [total, total])
  assert.equal((await actions(hire.id)).filter(action => action === 'upload').length, total)
})

test('views and opens are logged first; if logging fails nothing is shown', async () => {
  const hire = await submitted()
  const { files: [packet], events } = await (await manager('GET', `/api/hires/${hire.id}`)).json()
  assert.deepEqual(events.map(event => [event.actor, event.action]), [['stef@example.test', 'create'], ['new hire', 'submit'], ['stef@example.test', 'view']])
  assert.equal((await manager('GET', `/api/files/${packet.id}`)).status, 200)
  assert.deepEqual((await rows("SELECT actor,file_id FROM events WHERE hire_id=? AND action='open'", hire.id)), [{ actor: 'stef@example.test', file_id: packet.id }])
  for (const path of [`/api/files/${packet.id}`, `/api/hires/${hire.id}`]) await refused(manager('GET', path, undefined, { use: { ...env, DB: noEvents } }), 503, 'unavailable')
  await assert.rejects(env.DB.prepare('DELETE FROM events').run(), /append-only/)
  await assert.rejects(env.DB.prepare("UPDATE events SET actor='x'").run(), /append-only/)
  await refused(manager('GET', `/api/files/${uuid()}`), 404, 'not_found')
  await refused(manager('GET', `/api/hires/${uuid()}`), 404, 'not_found')
})

test('review, needs-changes and end follow the status rules', async () => {
  const hire = await makeHire(), path = `/api/hires/${hire.id}`
  const review = { submittedAt: '2026-01-01T00:00:00.000Z', identityConfirmed: true, w4Received: true, i9OnPaper: true, orientation: [...ORIENTATION] }
  await refused(manager('POST', `${path}/complete`, review), 409, 'conflict')
  await newhire('/api/submit', hire.token, submission())
  const first = (await hireRow(hire.id)).submitted_at
  await refused(manager('POST', `${path}/revoke`, {}), 409, 'conflict')
  await refused(manager('POST', `${path}/link`, { reason: ' ' }), 400, 'invalid', ['reason'])
  const { link } = await (await manager('POST', `${path}/link`, { reason: 'Fix the address' })).json()
  assert.equal((await hireRow(hire.id)).status, 'waiting')
  assert.equal((await newhire('/api/submit', link.split('#')[1], submission())).status, 200)
  assert.deepEqual(await objects(hire.id), [2, 2], 'the earlier packet is kept')

  review.submittedAt = (await hireRow(hire.id)).submitted_at
  await refused(manager('POST', `${path}/complete`, review), 409, 'conflict')
  const { file } = await (await upload(hire.id)).json()
  await refused(manager('POST', `${path}/complete`, { ...review, orientation: ORIENTATION.slice(1) }), 400, 'invalid', ['orientation'])
  await refused(manager('POST', `${path}/complete`, { ...review, i9OnPaper: false }), 400, 'invalid', ['i9OnPaper'])
  await manager('POST', `/api/files/${file.id}/delete`, { reason: 'Blurry' })
  await refused(manager('POST', `${path}/complete`, review), 409, 'conflict')
  await upload(hire.id)
  assert.notEqual(first, review.submittedAt)
  await refused(manager('POST', `${path}/complete`, { ...review, submittedAt: first }), 409, 'conflict')
  await refused(manager('POST', `${path}/complete`, { ...review, submittedAt: undefined }), 400, 'invalid', ['submittedAt'])
  await refused(manager('POST', `${path}/end`, { endDate: '2026-06-01' }), 409, 'conflict')
  const both = await Promise.all([1, 2].map(() => manager('POST', `${path}/complete`, review)))
  assert.deepEqual(both.map(response => response.status).sort(), [200, 409])
  await refused(manager('POST', `${path}/link`, { reason: 'Late' }), 409, 'conflict')
  for (const endDate of ['2025-12-31', '0026-06-01', '2101-01-01']) await refused(manager('POST', `${path}/end`, { endDate }), 400, 'invalid', ['endDate'])
  assert.equal((await manager('POST', `${path}/end`, { endDate: '2026-06-01' })).status, 200)
  const detail = await (await manager('GET', path)).json()
  assert.deepEqual([detail.hire.status, detail.hire.completedBy, detail.hire.i9DisposalDate], ['complete', 'stef@example.test', '2029-01-05'])
  assert.deepEqual(await actions(hire.id), ['create', 'submit', 'link', 'submit', 'upload', 'file_delete', 'upload', 'complete', 'end', 'view'])
})

test('I-9 disposal date: the later rule, and February 29', () => {
  assert.equal(i9DisposalDate('2026-01-05', null), null)
  assert.equal(i9DisposalDate('2020-01-05', '2026-06-01'), '2027-06-01')
  assert.equal(i9DisposalDate('2025-06-01', '2027-06-01'), '2028-06-01')
  assert.equal(i9DisposalDate('2024-02-29', '2024-03-01'), '2027-03-01')
  assert.equal(i9DisposalDate('2020-01-01', '2024-02-29'), '2025-03-01')
  assert.equal(i9DisposalDate('2025-02-28', '2025-03-01'), '2028-02-28')
})

test('deletion is logged, then clears both buckets, then marks; can be retried, and keeps only the history', async () => {
  const hire = await submitted(), path = `/api/hires/${hire.id}`, { file } = await (await upload(hire.id, { kind: 'id', name: 'Zoë Núñez.pdf' })).json()
  const silent = { use: { ...env, DB: noEvents } }, broken = { use: { ...env, BACKUP: override(env.BACKUP, { delete: boom }) } }, erase = { reason: 'Asked to', confirmName: 'Zoë Núñez 王小明' }
  const [packet] = await rows("SELECT id FROM files WHERE hire_id=? AND kind='packet'", hire.id)
  await refused(manager('POST', `/api/files/${packet.id}/delete`, { reason: 'No' }), 409, 'conflict')

  await refused(manager('POST', `/api/files/${file.id}/delete`, { reason: 'Wrong person' }, silent), 503, 'unavailable')
  await refused(manager('POST', `${path}/delete`, erase, silent), 503, 'unavailable')
  assert.deepEqual(await objects(hire.id), [2, 2])
  await refused(manager('POST', `/api/files/${file.id}/delete`, { reason: 'Wrong person' }, broken), 503, 'unavailable')
  assert.equal((await rows('SELECT deleted_at FROM files WHERE id=?', file.id))[0].deleted_at, null)
  for (let again = 0; again < 2; again++) assert.equal((await manager('POST', `/api/files/${file.id}/delete`, { reason: 'Wrong person' })).status, 200)
  assert.deepEqual(await objects(hire.id), [1, 1])
  await refused(manager('GET', `/api/files/${file.id}`), 404, 'not_found')

  await upload(hire.id, { name: 'Zoë W4.pdf' })
  await env.FILES.put(`${hire.id}/left-by-an-interrupted-save`, 'x')
  await refused(manager('POST', `${path}/delete`, { ...erase, confirmName: 'Zoe' }), 400, 'invalid', ['confirmName'])
  await refused(manager('POST', `${path}/delete`, erase, broken), 503, 'unavailable')
  assert.equal((await hireRow(hire.id)).status, 'ready')
  assert.equal((await manager('POST', `${path}/delete`, erase)).status, 200)
  await env.BACKUP.put(`${hire.id}/late-orphan`, 'x')
  await refused(manager('POST', `${path}/delete`, erase, broken), 503, 'unavailable')
  assert.equal((await manager('POST', `${path}/delete`, erase)).status, 200)
  assert.deepEqual(await objects(hire.id), [0, 0])
  const row = await hireRow(hire.id)
  assert.deepEqual([row.status, row.name, row.position, row.pay_rate, row.pages, row.token_hash], ['deleted', '', '', '', '[]', null])
  assert.ok(!JSON.stringify(await rows('SELECT * FROM files WHERE hire_id=?', hire.id)).includes('Zoë'))
  assert.ok(!(await (await manager('GET', '/api/hires')).json()).hires.some(item => item.id === hire.id))
  const kept = await (await manager('GET', path)).json()
  assert.deepEqual([kept.hire.status, kept.files], ['deleted', []])
  assert.deepEqual(await actions(hire.id), ['create', 'submit', 'upload', 'file_delete', 'file_delete', 'upload', 'delete', 'delete', 'view'])
  await refused(upload(hire.id), 409, 'conflict')
  assert.deepEqual(await objects(hire.id), [0, 0])
  await refused(manager('GET', `/api/files/${packet.id}`), 404, 'not_found')
})

test('a file that arrives during a deletion is not left behind', async () => {
  const hire = await makeHire(), erase = { reason: 'Test', confirmName: 'Zoë Núñez 王小明' }
  let once = false
  const BACKUP = override(env.BACKUP, { list: async options => {
    const page = await env.BACKUP.list(options)
    if (!once) { once = true; assert.equal((await upload(hire.id)).status, 200) }
    return page
  } })
  await refused(manager('POST', `/api/hires/${hire.id}/delete`, erase, { use: { ...env, BACKUP } }), 409, 'delete_unfinished')
  assert.equal((await hireRow(hire.id)).status, 'waiting')
  assert.deepEqual(await objects(hire.id), [1, 1])
  assert.equal((await manager('POST', `/api/hires/${hire.id}/delete`, erase)).status, 200)
  assert.deepEqual(await objects(hire.id), [0, 0])
  assert.deepEqual(await actions(hire.id), ['create', 'delete', 'upload', 'delete'])
})

test('both Workers bundle within the free plan limit', async () => {
  await Promise.all(['newhire', 'manager'].map(async name => {
    const out = join(scratch, name)
    const { stdout } = await promisify(execFile)('node', ['node_modules/wrangler/bin/wrangler.js', 'deploy', '--dry-run', '--outdir', out, '--config', `hiring/wrangler.${name}.jsonc`])
    assert.ok((await stat(join(out, `${name}.js`))).size > 0)
    const gzip = Number(stdout.match(/gzip: ([\d.]+) KiB/)[1])
    assert.ok(gzip < 3 * 1024, `${name} is ${gzip} KiB compressed`)
  }))
})
