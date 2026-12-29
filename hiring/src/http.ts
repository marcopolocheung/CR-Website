import type { z } from 'zod'
import { MAX_JSON, PAGES, type Env, type Page } from './contract'

const STATUS = { invalid: 400, unauthorized: 401, forbidden: 403, not_found: 404, link_invalid: 410, conflict: 409, delete_unfinished: 409, policy_changed: 409,
  too_large: 413, bad_type: 415, unavailable: 503 }
export class Refused extends Error {
  constructor(readonly code: keyof typeof STATUS, readonly fields?: string[]) { super(code) }
}

const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self' data:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000', 'X-Robots-Tag': 'noindex',
}
export const reply = (body: BodyInit, headers: Record<string, string>, status = 200) => new Response(body, { status, headers: { ...HEADERS, ...headers } })
export const json = (data: unknown, status = 200) => reply(JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8' }, status)

/** Unexpected errors say nothing and are not logged: their text could hold request data. */
export async function answer(work: () => Promise<Response>): Promise<Response> {
  try { return await work() } catch (error) {
    const { code, fields } = error instanceof Refused ? error : new Refused('unavailable')
    return json({ error: code, fields }, STATUS[code])
  }
}

export function checkOrigin(request: Request, url: URL) {
  if (request.method !== 'GET' && request.headers.get('Origin') !== url.origin) throw new Refused('forbidden')
}

/** Counts while reading, because Content-Length can be missing or wrong. */
export async function readBody(request: Request, max: number): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(request.headers.get('Content-Length')) > max) throw new Refused('too_large')
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = request.body?.getReader()
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) { await reader.cancel().catch(() => {}); throw new Refused('too_large') }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength }
  return bytes
}

export async function readJson(request: Request): Promise<unknown> {
  const bytes = await readBody(request, MAX_JSON)
  try { return JSON.parse(new TextDecoder().decode(bytes)) } catch { throw new Refused('invalid') }
}

/** Field paths only, never values. A signature is named by its page rather than its position. */
export function check<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body)
  if (result.success) return result.data
  const fields = result.error.issues.map(({ path }) => {
    if (path[0] !== 'signatures' || path.length < 2) return path.join('.')
    const page = (body as { signatures: ({ page?: Page } | null)[] }).signatures[path[1] as number]?.page
    return page && PAGES.includes(page) ? `signatures.${page}` : 'signatures'
  })
  throw new Refused('invalid', [...new Set(fields.filter(Boolean))])
}

const FONTS = ['/fonts/archivo-variable.ttf', '/fonts/grenze-variable.ttf']
/** Only this Worker's own page. The other Worker's files are in the same folder and must not be served. */
export async function asset(env: Env, url: URL, page: 'newhire' | 'manager'): Promise<Response> {
  const path = url.pathname === '/' ? `/${page}.html` : url.pathname
  const font = FONTS.includes(path)
  if (!font && ![`/${page}.html`, `/${page}.css`, `/${page}.js`, '/base.css'].includes(path)) throw new Refused('not_found')
  const file = await env.ASSETS.fetch(new URL(path, url).href)
  if (file.status !== 200) throw new Refused('not_found')
  return reply(await file.arrayBuffer(), { 'Content-Type': file.headers.get('Content-Type') ?? 'application/octet-stream',
    ...(font && { 'Cache-Control': 'public, max-age=604800' }) })
}
