import test from 'node:test'
import assert from 'node:assert/strict'
import { SignJWT, UnsecuredJWT } from 'jose'
import { actions, AUD, email, entries, env, hireInput, hireRow, jiti, jwk, login, makeHire, manager, MANAGER, newhire, NEWHIRE, objects,
  override, POLICY_VERSION, refused, rows, signIn, SSN, stranger, submission, submitted, TEAM } from './test-setup.mjs'
const { MAX_JSON } = await jiti.import('./contract.ts')
const { renderPacket } = await jiti.import('./packet.ts')

test('each entry exports only its handler', () => {
  for (const entry of Object.values(entries)) assert.deepEqual(Object.keys(entry).filter(key => key !== '__esModule'), ['default'])
})

test('manager: missing, forged, expired, wrong-audience and wrong-issuer logins are refused everywhere', async () => {
  const unsigned = new UnsecuredJWT({ email: 'stef@example.test' }).setIssuer(TEAM).setAudience(AUD).setExpirationTime('5m').encode()
  const secret = new SignJWT({ email: 'stef@example.test' }).setProtectedHeader({ alg: 'HS256', kid: 'one' }).setIssuer(TEAM).setAudience(AUD).setExpirationTime('5m').sign(new TextEncoder().encode(jwk.n))
  const bad = [null, 'nonsense', unsigned, await secret, await signIn({}, { key: stranger.privateKey }), await signIn({}, { exp: '-1m' }), await signIn({}, { exp: null }),
    await signIn({}, { audience: 'other' }), await signIn({}, { issuer: 'https://evil.test' })]
  for (const token of bad) for (const path of ['/', '/manager.js', '/fonts/archivo-variable.ttf', '/api/me', '/api/hires', '/nothing'])
    await refused(manager('GET', path, undefined, { token }), 401, 'unauthorized')
  await refused(manager('POST', '/api/hires', hireInput(), { token: null }), 401, 'unauthorized')
})

test('manager: only listed emails, in any case; every missing setting refuses', async () => {
  assert.deepEqual(await (await manager('GET', '/api/me', undefined, { token: await signIn({ email: 'STEF@Example.test' }) })).json(), { email: 'stef@example.test' })
  for (const email of ['other@example.test', 'example.test', '', undefined, ['stef@example.test']])
    await refused(manager('GET', '/', undefined, { token: await signIn({ email }) }), 403, 'forbidden')
  for (const key of ['TEAM_DOMAIN', 'POLICY_AUD', 'ALLOWED_EMAILS']) for (const value of [undefined, '', ' , '])
    await refused(manager('GET', '/api/me', undefined, { use: { ...env, [key]: value } }), 401, 'unauthorized')
})

test('assets: each Worker serves only its own page, with the protective headers and no CORS', async () => {
  const get = { manager: path => manager('GET', path), newhire: path => entries.newhire.default.fetch(new Request(NEWHIRE + path), env, {}) }
  for (const [own, other] of [['manager', 'newhire'], ['newhire', 'manager']]) {
    assert.equal(await (await get[own]('/')).text(), `/${own}.html`)
    for (const path of ['/', `/${own}.html`, `/${own}.css`, `/${own}.js`, '/base.css', '/fonts/archivo-variable.ttf', '/fonts/grenze-variable.ttf']) {
      const { status, headers } = await get[own](path)
      assert.equal(status, 200, path)
      assert.match(headers.get('Content-Security-Policy'), /^default-src 'none'; script-src 'self'; style-src 'self'; .*form-action 'none'; frame-ancestors 'none'; base-uri 'none'$/)
      assert.equal(headers.get('Cache-Control'), path.startsWith('/fonts/') ? 'public, max-age=604800' : 'no-store')
      assert.deepEqual(['X-Content-Type-Options', 'Referrer-Policy', 'X-Robots-Tag', 'Access-Control-Allow-Origin'].map(name => headers.get(name)), ['nosniff', 'no-referrer', 'noindex', null])
      assert.ok(headers.get('Strict-Transport-Security'))
    }
    for (const path of [`/${other}.html`, `/${other}.css`, `/${other}.js`, '/fonts/', '/index.html', '/%6danager.html', '/api/none']) {
      const response = await get[own](path)
      assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff')
      await refused(response, 404, 'not_found')
    }
  }
  await refused(get.newhire('/api/open'), 404, 'not_found')
  await refused(get.newhire('/api/hires'), 404, 'not_found')
})

test('writes need the same Origin', async () => {
  const hire = await makeHire()
  for (const Origin of ['https://evil.test', 'null', NEWHIRE]) await refused(manager('POST', '/api/hires', hireInput(), { headers: { Origin } }), 403, 'forbidden')
  for (const Origin of ['https://evil.test', 'null', MANAGER]) await refused(newhire('/api/open', hire.token, {}, { headers: { Origin } }), 403, 'forbidden')
  await refused(entries.newhire.default.fetch(new Request(`${NEWHIRE}/api/open`, { method: 'POST', headers: { 'X-Hire-Token': hire.token } }), env, {}), 403, 'forbidden')
  await refused(entries.manager.default.fetch(new Request(`${MANAGER}/api/hires/${hire.id}/revoke`, { method: 'POST', body: '{}', headers: { 'Cf-Access-Jwt-Assertion': login } }), env, {}), 403, 'forbidden')
})

test('a link is shown once, stored only as a hash, and opens the assigned pages', async () => {
  const hire = await makeHire()
  assert.match(hire.link, /^https:\/\/newhire\.test\/#[A-Za-z0-9_-]{43}$/)
  assert.match(hire.qr, /^<svg/)
  const hours = (Date.parse(hire.expiresAt) - Date.now()) / 3600_000
  assert.ok(hours > 71.9 && hours <= 72)
  assert.ok(!JSON.stringify(await hireRow(hire.id)).includes(hire.token))
  const response = await newhire('/api/open', hire.token), opened = await response.json()
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.equal(opened.policyVersion, POLICY_VERSION)
  assert.deepEqual(Object.keys(opened.hire).sort(), ['name', 'pages', 'payRate', 'position', 'startDate', 'store', 'uniform'])
  for (const lang of ['en', 'es']) assert.deepEqual(Object.keys(opened.policies[lang]), ['rules', 'uniform'])

  const input = hireInput()
  assert.equal((await manager('POST', '/api/hires', input)).status, 200)
  await refused(manager('POST', '/api/hires', input), 409, 'conflict')
  assert.equal((await rows('SELECT 1 FROM hires WHERE operation_id=?', input.operationId)).length, 1)
  const none = hireInput()
  await refused(manager('POST', '/api/hires', none, { use: { ...env, NEWHIRE_ORIGIN: '' } }), 503, 'unavailable')
  assert.equal((await rows('SELECT 1 FROM hires WHERE operation_id=?', none.operationId)).length, 0)
})

test('wrong, expired, revoked, replaced and used links are all the same refusal', async () => {
  const [expired, revoked, replaced, used] = await Promise.all([makeHire(), makeHire(), makeHire(), submitted()])
  await env.DB.prepare('UPDATE hires SET link_expires_at=? WHERE id=?').bind(new Date(Date.now() - 1000).toISOString(), expired.id).run()
  assert.equal((await manager('POST', `/api/hires/${revoked.id}/revoke`, {})).status, 200)
  const next = await (await manager('POST', `/api/hires/${replaced.id}/link`, { reason: 'Lost it' })).json()
  const answers = new Set()
  for (const token of ['', 'x', 'A'.repeat(43), expired.token, revoked.token, replaced.token, used.token])
    for (const path of ['/api/open', '/api/submit']) answers.add(JSON.stringify(await refused(newhire(path, token, submission()), 410, 'link_invalid')))
  assert.equal(answers.size, 1)
  assert.equal((await newhire('/api/open', next.link.split('#')[1])).status, 200)
  assert.deepEqual(await actions(expired.id), ['create'])
  assert.deepEqual(await actions(replaced.id), ['create', 'link'])
})

test('a D1 reply lost after saving is still success, and the packet stays', async () => {
  const hire = await makeHire(), body = submission()
  const DB = override(env.DB, { batch: async list => { await env.DB.batch(list); throw new Error('synthetic lost reply') } })
  assert.equal((await newhire('/api/submit', hire.token, body, { use: { ...env, DB } })).status, 200)
  assert.equal((await newhire('/api/submit', hire.token, body)).status, 200)
  assert.deepEqual(await objects(hire.id), [1, 1])
  assert.deepEqual(await actions(hire.id), ['create', 'submit'])
})

test('policy version, signatures and fields are checked, naming fields but never values', async () => {
  const { id, token } = await makeHire(), sign = (...pages) => pages.map(page => ({ page, read: true, name: 'Zoë' }))
  const send = body => newhire('/api/submit', token, body)
  await refused(send(submission({ policyVersion: 'old' })), 409, 'policy_changed')
  await refused(send(submission({ signatures: sign('rules') })), 400, 'invalid', ['signatures.uniform'])
  await refused(send(submission({ signatures: sign('rules', 'uniform', 'cashier') })), 400, 'invalid', ['signatures.cashier'])
  await refused(send(submission({ signatures: sign('rules', 'uniform', 'rules') })), 400, 'invalid', ['signatures.rules'])
  await refused(send(submission({ signatures: [...sign('rules'), { page: 'uniform', read: false, name: 'Zoë' }] })), 400, 'invalid', ['signatures.uniform'])
  await refused(send(submission({ signatures: [null] })), 400, 'invalid', ['signatures'])
  const wrong = await refused(send(submission({}, { ssn: '000123456', birthday: '2001-02-29' })), 400, 'invalid', ['info.ssn', 'info.birthday'])
  assert.ok(!JSON.stringify(wrong).includes('123456'))
  assert.ok(!JSON.stringify(await refused(send({ ...submission(), [SSN]: 1 }), 400, 'invalid')).includes(SSN))
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date())
  for (const birthday of ['0026-01-05', '1899-12-31', today, '2100-01-01']) await refused(send(submission({}, { birthday })), 400, 'invalid', ['info.birthday'])
  for (const name of ['\u200b', '...', '123']) {
    await refused(send(submission({ signatures: [...sign('rules'), { page: 'uniform', read: true, name }] })), 400, 'invalid', ['signatures.uniform'])
    await refused(send(submission({}, { firstName: name, lastName: name })), 400, 'invalid', ['info.firstName', 'info.lastName'])
    await refused(manager('POST', '/api/hires', hireInput({ name })), 400, 'invalid', ['name'])
  }
  for (const startDate of ['0026-01-05', '1999-12-31', '2101-01-01']) await refused(manager('POST', '/api/hires', hireInput({ startDate })), 400, 'invalid', ['startDate'])
  await refused(send({ pad: 'x'.repeat(MAX_JSON) }), 413, 'too_large')
  await refused(manager('POST', '/api/hires', hireInput({ pages: ['uniform'], startDate: '2026-02-30' })), 400, 'invalid', ['startDate', 'pages'])
  assert.deepEqual(await objects(id), [0, 0])
})

test('the packet is one escaped, script-free page with everything signed, in both languages', async () => {
  const evil = `<script>alert("x")</script>'&`, hire = await makeHire({ name: evil, position: evil, uniform: { shirts: 2, caps: 1, other: evil } })
  const { policies } = await (await newhire('/api/open', hire.token)).json()
  await newhire('/api/submit', hire.token, submission({ lang: 'es', signatures: ['rules', 'uniform'].map(page => ({ page, read: true, name: evil })) }, { firstName: evil, lastName: '王小明 😀' }))
  const { files: [packet] } = await (await manager('GET', `/api/hires/${hire.id}`)).json()
  assert.equal(packet.kind, 'packet')
  const response = await manager('GET', `/api/files/${packet.id}`), html = await response.text()
  assert.equal(response.headers.get('Content-Security-Policy'), "sandbox; default-src 'none'; style-src 'unsafe-inline'")
  assert.equal(response.headers.get('Content-Type'), 'text/html; charset=utf-8')
  assert.equal(response.headers.get('Content-Disposition'), null)
  assert.ok(!/<script|<link|<img|\bsrc=|@import|url\(/i.test(html))
  const text = html.replace(/<[^>]*>/g, '\n').replace(/&#(\d+);/g, (_, code) => String.fromCharCode(code))
  for (const page of ['rules', 'uniform']) {
    const { title, agree, blocks } = policies.es[page]
    for (const part of [title, agree, ...blocks.flatMap(block => block.type === 'table' ? [...block.head, ...block.rows.flat()] : [block.text])]) assert.ok(text.includes(part), part)
  }
  for (const part of [evil, SSN, '王小明 😀', 'First name / Nombre', 'I have read this / He leído esto', 'Spanish / Español', POLICY_VERSION, '(UTC)', '(America/Chicago)', '(210) 555-0100', '$12.50'])
    assert.ok(text.includes(part), part)
  const text2 = { title: 'T', blocks: [], agree: 'A' }
  const english = renderPacket({ ...hireInput(), name: 'Ann' }, ['rules'], { rules: text2 }, submission({ signatures: [{ page: 'rules', read: true, name: 'Ann' }] }), new Date('2026-07-01T03:30:00Z'))
  assert.ok(english.includes('2026-07-01T03:30:00.000Z') && english.includes('June 30, 2026') && !english.includes('Nombre'))
})
