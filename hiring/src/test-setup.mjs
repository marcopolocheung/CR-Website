// Shared by the hiring tests: one local platform per test process, made-up sign-in keys and captured email.
import { after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createJiti } from 'jiti'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'

export const scratch = await mkdtemp(join(tmpdir(), 'hiring-test-'))
// Wrangler reads these at import, so they are set first; the real config folder is never written.
process.env.XDG_CONFIG_HOME = scratch
process.env.WRANGLER_LOG_PATH = scratch
process.env.WRANGLER_SEND_METRICS = 'false'
const { getPlatformProxy, unstable_splitSqlQuery } = await import('wrangler')

export const jiti = createJiti(import.meta.url)
export const entries = { manager: await jiti.import('./manager.ts'), newhire: await jiti.import('./newhire.ts') }
export const { POLICY_VERSION } = await jiti.import('./policies.ts')

export const MANAGER = 'https://manager.test', NEWHIRE = 'https://newhire.test', TEAM = 'https://team.cloudflareaccess.test', AUD = 'synthetic-audience'
export const SSN = '000-12-3456'
const platform = await getPlatformProxy({ configPath: 'hiring/wrangler.local.jsonc', persist: false, remoteBindings: false })
after(async () => { await platform.dispose(); await rm(scratch, { recursive: true, force: true }) })
await platform.env.DB.batch(unstable_splitSqlQuery(await readFile('hiring/migrations/0001_hiring.sql', 'utf8')).map(sql => platform.env.DB.prepare(sql)))

// Answers every path, so a 404 can only come from the Worker's own list.
const ASSETS = { fetch: async url => new Response(new URL(url).pathname, { headers: { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*' } }) }
export const env = { DB: platform.env.DB, FILES: platform.env.FILES, BACKUP: platform.env.BACKUP, ASSETS,
  TEAM_DOMAIN: TEAM, POLICY_AUD: AUD, ALLOWED_EMAILS: 'Stef@example.test, hr@example.test', NEWHIRE_ORIGIN: NEWHIRE,
  MANAGER_ORIGIN: MANAGER, NOTIFY_TO: 'stef@example.test, hr@example.test', NOTIFY_FROM: 'hiring@example.test', RESEND_API_KEY: 'synthetic-key' }

export const signer = await generateKeyPair('RS256'), stranger = await generateKeyPair('RS256')
export const jwk = { ...await exportJWK(signer.publicKey), kid: 'one', alg: 'RS256' }
/** `sent` is emptied before each test; `answer` is what the email service replies. */
export const email = {}
globalThis.fetch = async (input, init) => {
  const url = String(input.url ?? input)
  if (url === `${TEAM}/cdn-cgi/access/certs`) return Response.json({ keys: [jwk] })
  if (url === 'https://api.resend.com/emails') { email.sent.push(init); return email.answer() }
  throw new Error('unexpected network call')
}
export const printed = []
for (const method of ['log', 'info', 'warn', 'error', 'debug']) console[method] = (...args) => { printed.push(args.map(String).join(' ')) }
beforeEach(() => { email.sent = []; email.answer = () => Response.json({ id: 'synthetic' }) })

export const signIn = (claims = {}, { key = signer.privateKey, issuer = TEAM, audience = AUD, exp = '5m' } = {}) => {
  const token = new SignJWT({ email: 'stef@example.test', ...claims }).setProtectedHeader({ alg: 'RS256', kid: 'one' }).setIssuer(issuer).setAudience(audience).setIssuedAt()
  return (exp ? token.setExpirationTime(exp) : token).sign(key)
}
export const login = await signIn()
export async function manager(method, path, body, { use = env, token = login, headers = {} } = {}) {
  const raw = body instanceof Uint8Array || body instanceof ReadableStream
  return entries.manager.default.fetch(new Request(MANAGER + path, { method, duplex: 'half', body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    headers: { ...(token && { 'Cf-Access-Jwt-Assertion': token }), ...(method !== 'GET' && { Origin: MANAGER }), ...headers } }), use, {})
}
export const newhire = (path, token, body = {}, { use = env, ctx = {}, headers = {} } = {}) => entries.newhire.default.fetch(new Request(NEWHIRE + path, {
  method: 'POST', body: JSON.stringify(body), headers: { Origin: NEWHIRE, 'X-Hire-Token': token, ...headers } }), use, ctx)

export const uuid = () => crypto.randomUUID()
export const hireInput = (changes = {}) => ({ operationId: uuid(), name: 'Zoë Núñez 王小明', store: 'CR3', position: 'Server', startDate: '2026-01-05', payRate: '12.50',
  pages: ['rules', 'uniform'], uniform: { shirts: 2, caps: 1, other: '' }, ...changes })
export async function makeHire(changes) {
  const response = await manager('POST', '/api/hires', hireInput(changes))
  assert.equal(response.status, 200)
  const made = await response.json()
  return { ...made, token: made.link.split('#')[1] }
}
export const submission = (changes = {}, info = {}) => ({ operationId: uuid(), lang: 'en', policyVersion: POLICY_VERSION,
  info: { firstName: 'Zoë', middleInitial: '', lastName: 'Núñez', address: '1 Test St', city: 'San Antonio', state: 'TX', zip: '78201', ssn: SSN, phone: '2105550100',
    birthday: '2000-02-29', maritalStatus: 'single', dependents: 0, ...info },
  signatures: ['rules', 'uniform'].map(page => ({ page, read: true, name: 'Zoë Núñez' })), ...changes })
export const bytesOf = (...parts) => new Uint8Array(Buffer.concat(parts.map(part => Buffer.from(part))))
export const PDF = bytesOf('%PDF-1.7 synthetic')
export const upload = (id, { kind = 'w4', name = 'scan.pdf', bytes = PDF, operationId = uuid(), ...options } = {}) =>
  manager('PUT', `/api/hires/${id}/files?kind=${kind}`, bytes, { ...options, headers: { 'X-Operation-Id': operationId, 'X-File-Name': encodeURIComponent(name) } })
export const submitted = async changes => { const hire = await makeHire(changes); assert.equal((await newhire('/api/submit', hire.token, submission())).status, 200); return hire }

export async function refused(response, status, error, fields) {
  response = await response
  const body = await response.json()
  assert.deepEqual([response.status, body.error], [status, error])
  if (fields) assert.deepEqual(body.fields, fields)
  return body
}
export const rows = async (sql, ...binds) => (await env.DB.prepare(sql).bind(...binds).all()).results
export const hireRow = async id => (await rows('SELECT * FROM hires WHERE id=?', id))[0]
export const actions = async id => (await rows('SELECT action FROM events WHERE hire_id=? ORDER BY seq', id)).map(row => row.action)
export const objects = async id => Promise.all([env.FILES, env.BACKUP].map(async bucket => (await bucket.list({ prefix: `${id}/` })).objects.length))
/** The real binding with some methods replaced. */
export const override = (target, methods) => new Proxy(target, { get: (object, key) => {
  const value = key in methods ? methods[key] : object[key]
  return typeof value === 'function' ? value.bind(object) : value
} })
export const boom = async () => { throw new Error('synthetic failure') }
