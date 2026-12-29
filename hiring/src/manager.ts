import { QRCodeSVG } from 'qrcode.react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { z } from 'zod'
import { downloadHeaders } from '../../worker/src/files'
import { requireManager } from './access'
import { HireInput, LINK_HOURS, MAX_UPLOAD, reason, Review, UPLOAD_KINDS, workDate, type Env } from './contract'
import { answer, asset, check, checkOrigin, json, readBody, readJson, Refused, reply } from './http'
import { completeHire, createHire, deleteFile, deleteHire, endHire, eraseObjects, fileById, hashToken, hireById, hireDetail, listHires, logEvent, replaceLink,
  revokeLink, saveUpload } from './store'

const Reason = z.strictObject({ reason })
const Deletion = z.strictObject({ reason, confirmName: z.string() })
const Ending = z.strictObject({ endDate: workDate })
const Upload = z.strictObject({ kind: z.enum(UPLOAD_KINDS), operationId: z.uuid() })

const PACKET_CSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'"
const TYPES = [
  { type: 'application/pdf', extension: 'pdf', magic: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { type: 'image/jpeg', extension: 'jpg', magic: [0xff, 0xd8, 0xff] },
  { type: 'image/png', extension: 'png', magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
]

async function newLink(env: Env) {
  const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  // A missing address throws here, before anything is saved.
  const link = `${new URL(env.NEWHIRE_ORIGIN!).origin}/#${token}`
  const qr = renderToStaticMarkup(createElement(QRCodeSVG, { value: link, size: 240, marginSize: 4 }))
  return { hash: await hashToken(token), shown: { link, qr, expiresAt: new Date(Date.now() + LINK_HOURS * 3600_000).toISOString() } }
}

/** The extension follows the contents, and hidden or path characters go. */
function displayName(header: string | null, fallback: string, extension: string) {
  let raw = ''
  try { raw = decodeURIComponent(header ?? '') } catch { /* use the fallback */ }
  const base = raw.replace(/[\\/\p{Cc}\p{Cf}]/gu, ' ').trim().replace(/\.[A-Za-z0-9]{1,5}$/, '')
  return `${[...base].slice(0, 120).join('').trim() || fallback}.${extension}`
}

async function upload(request: Request, env: Env, url: URL, hireId: string, actor: string) {
  const { kind, operationId } = check(Upload, { kind: url.searchParams.get('kind'), operationId: request.headers.get('X-Operation-Id') })
  const bytes = await readBody(request, MAX_UPLOAD)
  const found = TYPES.find(({ magic }) => magic.every((byte, at) => bytes[at] === byte))
  if (!found) throw new Refused('bad_type')
  return json({ file: await saveUpload(env, { hireId, operationId, kind, actor, bytes, type: found.type,
    name: displayName(request.headers.get('X-File-Name'), kind, found.extension) }) })
}

async function openFile(env: Env, id: string, actor: string) {
  const file = await fileById(env.DB, id)
  if (!file || file.deleted_at) throw new Refused('not_found')
  await logEvent(env.DB, { hireId: file.hire_id, fileId: id, actor, action: 'open' })
  const object = await env.FILES.get(file.object_key)
  if (!object) throw new Refused('unavailable')
  const headers = file.kind === 'packet' ? { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PACKET_CSP } : downloadHeaders(file.name, file.size)
  return reply(await object.arrayBuffer(), headers)
}

async function api(request: Request, env: Env, url: URL, actor: string): Promise<Response> {
  const { method } = request, route = `${method} ${url.pathname}`
  const done = (changed: boolean) => { if (!changed) throw new Refused('conflict'); return json({ ok: true }) }
  if (route === 'GET /api/me') return json({ email: actor })
  if (route === 'GET /api/hires') return json({ hires: await listHires(env.DB) })
  if (route === 'POST /api/hires') {
    const input = check(HireInput, await readJson(request)), { hash, shown } = await newLink(env)
    const id = await createHire(env.DB, input, hash, shown.expiresAt, actor)
    if (!id) throw new Refused('conflict')
    return json({ id, ...shown })
  }

  const [, group, id, action = ''] = url.pathname.match(/^\/api\/(hires|files)\/([0-9a-f-]{36})(?:\/([a-z]+))?$/) ?? []
  if (group === 'files') {
    if (method === 'GET' && !action) return openFile(env, id, actor)
    if (method !== 'POST' || action !== 'delete') throw new Refused('not_found')
    const { reason } = check(Reason, await readJson(request)), file = await fileById(env.DB, id)
    if (!file) throw new Refused('not_found')
    if (file.kind === 'packet') throw new Refused('conflict')
    if (!file.deleted_at) await deleteFile(env, file, actor, reason)
    return json({ ok: true })
  }

  const hire = group === 'hires' ? await hireById(env.DB, id) : null
  if (!hire) throw new Refused('not_found')
  switch (`${method} ${action}`) {
    case 'GET ': return json(await hireDetail(env.DB, hire, actor))
    case 'PUT files': return upload(request, env, url, id, actor)
    case 'POST link': {
      const { reason } = check(Reason, await readJson(request)), { hash, shown } = await newLink(env)
      if (!await replaceLink(env.DB, id, hash, shown.expiresAt, actor, reason)) throw new Refused('conflict')
      return json(shown)
    }
    case 'POST revoke': check(z.strictObject({}), await readJson(request)); return done(await revokeLink(env.DB, id, actor))
    case 'POST complete': {
      const { submittedAt } = check(Review, await readJson(request))
      return done(await completeHire(env.DB, id, actor, submittedAt))
    }
    case 'POST end': {
      const { endDate } = check(Ending, await readJson(request))
      if (endDate < hire.start_date) throw new Refused('invalid', ['endDate'])
      return done(await endHire(env.DB, id, actor, endDate))
    }
    case 'POST delete': {
      const { reason, confirmName } = check(Deletion, await readJson(request))
      // Already gone: a repeat is not a failure, and clears anything a late save left in storage.
      if (hire.status === 'deleted') await eraseObjects(env, id)
      else if (confirmName.trim() !== hire.name) throw new Refused('invalid', ['confirmName'])
      else await deleteHire(env, id, actor, reason)
      return json({ ok: true })
    }
    default: throw new Refused('not_found')
  }
}

const worker = {
  fetch: (request: Request, env: Env) => answer(async () => {
    const actor = await requireManager(request, env), url = new URL(request.url)
    checkOrigin(request, url)
    return request.method === 'GET' && !url.pathname.startsWith('/api/') ? asset(env, url, 'manager') : api(request, env, url, actor)
  }),
}
export default worker
