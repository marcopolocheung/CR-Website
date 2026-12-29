// Runs both hiring Workers on loopback with temporary storage, made-up sign-in keys and captured email.
// Usage (repo root): node scripts/hiring-dev.mjs   Prints one JSON line when ready. Synthetic data only.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, normalize } from 'node:path'
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'
import { createJiti } from 'jiti'
import { SignJWT, exportJWK, generateKeyPair } from 'jose'

const jiti = createJiti(import.meta.url)
const { default: newhire } = await jiti.import('../hiring/src/newhire.ts')
const { default: manager } = await jiti.import('../hiring/src/manager.ts')
const NEWHIRE = 'http://127.0.0.1:3071', MANAGER = 'http://127.0.0.1:3072', TEAM = 'https://synthetic.cloudflareaccess.com', AUD = 'synthetic-aud'
const { publicKey, privateKey } = await generateKeyPair('RS256')
const jwk = { ...await exportJWK(publicKey), kid: 'k1', alg: 'RS256', use: 'sig' }
const jwt = await new SignJWT({ email: 'stef@example.com' }).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(TEAM).setAudience(AUD).setIssuedAt().setExpirationTime('1h').sign(privateKey)

// Nothing leaves this machine: only the two known outside addresses are answered, and both here.
const emails = []
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input)
  if (url === `${TEAM}/cdn-cgi/access/certs`) return Response.json({ keys: [jwk] })
  if (url === 'https://api.resend.com/emails') { emails.push(String(init?.body)); return Response.json({ id: 'synthetic' }) }
  throw new Error(`Blocked outside request: ${url}`)
}

const platform = await getPlatformProxy({ configPath: 'hiring/wrangler.local.jsonc', persist: false, remoteBindings: false })
await platform.env.DB.batch(unstable_splitSqlQuery(await readFile('hiring/migrations/0001_hiring.sql', 'utf8')).map(sql => platform.env.DB.prepare(sql)))
const types = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', ttf: 'font/ttf' }
const ASSETS = { fetch: async input => {
  const path = normalize(decodeURIComponent(new URL(input instanceof Request ? input.url : input).pathname))
  try { return new Response(await readFile(join('hiring/public', path)), { headers: { 'Content-Type': types[path.split('.').pop()] ?? 'application/octet-stream' } }) }
  catch { return new Response('Not found', { status: 404 }) }
} }
const env = { ...platform.env, ASSETS, TEAM_DOMAIN: TEAM, POLICY_AUD: AUD, ALLOWED_EMAILS: 'stef@example.com', NEWHIRE_ORIGIN: NEWHIRE,
  MANAGER_ORIGIN: MANAGER, NOTIFY_TO: 'stef@example.com', NOTIFY_FROM: 'app@example.com', RESEND_API_KEY: 'synthetic' }

function listen(worker, origin) {
  return createServer(async (req, res) => {
    // Test-only peek at captured email. It is part of this script, not of either Worker.
    if (worker === manager && req.url === '/__emails') return res.end(JSON.stringify(emails))
    const chunks = []; for await (const chunk of req) chunks.push(chunk)
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks)
    const response = await worker.fetch(new Request(origin + req.url, { method: req.method, headers: req.headers, body }), env, { waitUntil: promise => promise })
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  }).listen(Number(new URL(origin).port), '127.0.0.1')
}
const servers = [listen(newhire, NEWHIRE), listen(manager, MANAGER)]
console.log(JSON.stringify({ newhire: NEWHIRE, manager: MANAGER, jwt }))
process.on('SIGTERM', async () => { servers.forEach(server => server.close()); await platform.dispose(); process.exit(0) })
