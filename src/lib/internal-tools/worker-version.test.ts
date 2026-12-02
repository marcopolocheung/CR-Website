import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkWorkerVersion, compareWorkerBuild, EXPECTED_WORKER_BUILD, needsWorkerUpdate } from './worker-version'

const expected = 'abc123def456'

test('the site expects the stamp committed beside the Worker bundle', () => {
  assert.match(EXPECTED_WORKER_BUILD, /^[0-9a-f]{12}$/)
  const bundle = readFileSync('worker/dashboard.js', 'utf8')
  assert.ok(bundle.includes(`var WORKER_BUILD = ${JSON.stringify(EXPECTED_WORKER_BUILD)};`),
    'worker/build.json and worker/dashboard.js disagree; run npm run worker:build')
})

test('matching, missing, foreign and source stamps are told apart', () => {
  assert.deepEqual(compareWorkerBuild(expected, { ok: true, build: expected }), { state: 'current', expected, live: expected })
  // Workers pasted before build stamps existed report no build: they are older.
  assert.deepEqual(compareWorkerBuild(expected, { ok: true, scheduleSnapshotVersion: 1 }), { state: 'behind', expected, live: null })
  assert.deepEqual(compareWorkerBuild(expected, { ok: true, build: '0123456789ab' }), { state: 'different', expected, live: '0123456789ab' })
  assert.deepEqual(compareWorkerBuild(expected, { ok: true, build: '__WORKER_BUILD__' }), { state: 'local', expected })
})

test('anything that is not a healthy reply says nothing rather than guess', () => {
  for (const body of [null, undefined, 'ok', {}, { ok: false, build: expected }, { ok: true, build: 7 }, { ok: true, build: '' }]) {
    assert.deepEqual(compareWorkerBuild(expected, body), { state: 'unknown', expected }, JSON.stringify(body))
  }
})

test('only behind and different ask for an update', () => {
  assert.equal(needsWorkerUpdate({ state: 'behind', expected, live: null }), true)
  assert.equal(needsWorkerUpdate({ state: 'different', expected, live: 'x' }), true)
  for (const state of ['current', 'local', 'unknown'] as const) {
    assert.equal(needsWorkerUpdate({ state, expected, live: expected } as never), false, state)
  }
})

test('loopback APIs are never asked; live APIs are asked for /api/health', async () => {
  const calls: string[] = []
  const fake = (async (url: string) => {
    calls.push(String(url))
    return new Response(JSON.stringify({ ok: true, build: 'feedfacecafe' }), { status: 200 })
  }) as unknown as typeof fetch
  for (const base of ['http://127.0.0.1:8787', 'http://localhost:8787', 'http://[::1]:8787']) {
    assert.deepEqual(await checkWorkerVersion({ base, fetch: fake, expected, fresh: true }), { state: 'local', expected })
  }
  assert.deepEqual(calls, [])
  assert.deepEqual(await checkWorkerVersion({ base: 'https://worker.example', fetch: fake, expected, fresh: true }),
    { state: 'different', expected, live: 'feedfacecafe' })
  assert.deepEqual(calls, ['https://worker.example/api/health'])
})

test('network failures and error statuses are unknown', async () => {
  const failing = (async () => { throw new TypeError('offline') }) as unknown as typeof fetch
  const erroring = (async () => new Response('nope', { status: 503 })) as unknown as typeof fetch
  assert.deepEqual(await checkWorkerVersion({ base: 'https://worker.example', fetch: failing, expected, fresh: true }), { state: 'unknown', expected })
  assert.deepEqual(await checkWorkerVersion({ base: 'https://worker.example', fetch: erroring, expected, fresh: true }), { state: 'unknown', expected })
})
