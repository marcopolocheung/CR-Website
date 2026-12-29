import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types'
import { sha256Hex } from '../../src/lib/files'
import type { Env, FileKind, HireDetail, HireEvent, HireFile, HireInput, HireSummary, Page, Status } from './contract'
import { Refused } from './http'

export type HireRow = { id: string; status: Status; name: string; store: HireInput['store']; position: string; start_date: string; pay_rate: string
  pages: string; uniform: string; token_hash: string | null; link_expires_at: string | null; submission_id: string | null; submitted_at: string | null
  completed_at: string | null; completed_by: string | null; end_date: string | null; created_at: string; created_by: string }
export type FileRow = { id: string; hire_id: string; kind: FileKind; name: string; type: string; size: number; sha256: string; object_key: string
  added_by: string; added_at: string; deleted_at: string | null }
type Entry = { hireId: string; actor: string; action: string; fileId?: string; detail?: string }
/** A true/false SQL expression. Every statement in a batch repeats it, and the one that makes it false goes last, so all happen or none. */
type Guard = { sql: string; binds: (string | number)[] }

const now = () => new Date().toISOString()
export const hashToken = (token: string) => sha256Hex(new TextEncoder().encode(token).buffer)

function event(db: D1Database, entry: Entry, guard: Guard = { sql: '1', binds: [] }) {
  return db.prepare(`INSERT INTO events (hire_id,file_id,at,actor,action,detail) SELECT ?,?,?,?,?,? WHERE ${guard.sql}`)
    .bind(entry.hireId, entry.fileId ?? null, now(), entry.actor, entry.action, entry.detail ?? '', ...guard.binds)
}
export async function logEvent(db: D1Database, entry: Entry) { await event(db, entry).run() }

/** Runs event and update together. False when the guard no longer held. */
async function change(db: D1Database, entry: Entry, set: string, values: string[], guard: Guard) {
  const [, updated] = await db.batch<{ id: string }>([event(db, entry, guard),
    db.prepare(`UPDATE hires SET ${set} WHERE id=? AND ${guard.sql} RETURNING id`).bind(...values, entry.hireId, ...guard.binds)])
  return updated.results.length === 1
}
const hireIs = (id: string, condition: string, ...binds: (string | number)[]): Guard =>
  ({ sql: `EXISTS (SELECT 1 FROM hires h WHERE h.id=? AND ${condition})`, binds: [id, ...binds] })

export const hireById = (db: D1Database, id: string) => db.prepare('SELECT * FROM hires WHERE id=?').bind(id).first<HireRow>()
export const hireByToken = (db: D1Database, hash: string) => db.prepare('SELECT * FROM hires WHERE token_hash=?').bind(hash).first<HireRow>()
export const fileById = (db: D1Database, id: string) => db.prepare('SELECT * FROM files WHERE id=?').bind(id).first<FileRow>()
export const pagesOf = (row: HireRow): Page[] => JSON.parse(row.pages)
/** The job facts the policy text and the packet print. */
export const jobOf = (row: HireRow) => ({ name: row.name, store: row.store, position: row.position, startDate: row.start_date, payRate: row.pay_rate,
  uniform: JSON.parse(row.uniform) as HireInput['uniform'] })

const summary = (row: HireRow): HireSummary => ({ id: row.id, name: row.name, store: row.store, position: row.position, startDate: row.start_date,
  status: row.status, linkExpiresAt: row.link_expires_at, submittedAt: row.submitted_at, completedAt: row.completed_at, createdAt: row.created_at })
const publicFile = (row: FileRow): HireFile => ({ id: row.id, kind: row.kind, name: row.name, size: row.size, sha256: row.sha256, addedBy: row.added_by, addedAt: row.added_at })

/** February 29 becomes March 1 in a shorter year: keep a day longer, never a day less. */
function addYears(date: string, years: number) {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(Date.UTC(year + years, month - 1, day)).toISOString().slice(0, 10)
}
export function i9DisposalDate(start: string, end: string | null): string | null {
  if (!end) return null
  const afterStart = addYears(start, 3), afterEnd = addYears(end, 1)
  return afterStart > afterEnd ? afterStart : afterEnd
}

export async function listHires(db: D1Database): Promise<HireSummary[]> {
  return (await db.prepare("SELECT * FROM hires WHERE status<>'deleted' ORDER BY created_at DESC, rowid DESC").all<HireRow>()).results.map(summary)
}
/** Logs the view first; a failed log throws, so nothing is shown. */
export async function hireDetail(db: D1Database, row: HireRow, actor: string): Promise<{ hire: HireDetail; files: HireFile[]; events: HireEvent[] }> {
  await logEvent(db, { hireId: row.id, actor, action: 'view' })
  const files = await db.prepare('SELECT * FROM files WHERE hire_id=? AND deleted_at IS NULL ORDER BY added_at, rowid').bind(row.id).all<FileRow>()
  const events = await db.prepare('SELECT at,actor,action,file_id AS fileId,detail FROM events WHERE hire_id=? ORDER BY seq').bind(row.id).all<HireEvent>()
  return { files: files.results.map(publicFile), events: events.results,
    hire: { ...summary(row), payRate: row.pay_rate, pages: pagesOf(row), uniform: jobOf(row).uniform, endDate: row.end_date,
      i9DisposalDate: i9DisposalDate(row.start_date, row.end_date), completedBy: row.completed_by, createdBy: row.created_by } }
}

/** Null when this operationId already made a hire. */
export async function createHire(db: D1Database, input: HireInput, hash: string, expiresAt: string, actor: string): Promise<string | null> {
  const id = crypto.randomUUID()
  const [inserted] = await db.batch<{ id: string }>([
    db.prepare(`INSERT INTO hires (id,operation_id,status,name,store,position,start_date,pay_rate,pages,uniform,token_hash,link_expires_at,created_at,created_by)
      VALUES (?,?,'waiting',?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(operation_id) DO NOTHING RETURNING id`)
      .bind(id, input.operationId, input.name, input.store, input.position, input.startDate, input.payRate, JSON.stringify(input.pages),
        JSON.stringify(input.uniform), hash, expiresAt, now(), actor),
    event(db, { hireId: id, actor, action: 'create' }, hireIs(id, '1')),
  ])
  return inserted.results.length ? id : null
}
export const replaceLink = (db: D1Database, hireId: string, hash: string, expiresAt: string, actor: string, detail: string) =>
  change(db, { hireId, actor, action: 'link', detail }, "status='waiting',token_hash=?,link_expires_at=?,submission_id=NULL,submitted_at=NULL", [hash, expiresAt],
    hireIs(hireId, "h.status IN ('waiting','ready')"))
export const revokeLink = (db: D1Database, hireId: string, actor: string) =>
  change(db, { hireId, actor, action: 'revoke' }, 'token_hash=NULL,link_expires_at=NULL', [], hireIs(hireId, "h.status='waiting'"))
export const completeHire = (db: D1Database, hireId: string, actor: string, submittedAt: string) =>
  change(db, { hireId, actor, action: 'complete' }, "status='complete',completed_at=?,completed_by=?", [now(), actor],
    hireIs(hireId, "h.status='ready' AND h.submitted_at=? AND EXISTS (SELECT 1 FROM files f WHERE f.hire_id=h.id AND f.kind='w4' AND f.deleted_at IS NULL)", submittedAt))
export const endHire = (db: D1Database, hireId: string, actor: string, endDate: string) =>
  change(db, { hireId, actor, action: 'end', detail: endDate }, 'end_date=?', [endDate], hireIs(hireId, "h.status='complete'"))

type NewFile = { hireId: string; operationId: string; kind: FileKind; name: string; type: string; bytes: Uint8Array<ArrayBuffer>; actor: string; action: string }
/** Both copies first, then the database. False when the guard no longer held. */
async function saveFile(env: Env, file: NewFile, guard: Guard, after: D1PreparedStatement[] = []): Promise<boolean> {
  const id = crypto.randomUUID(), key = `${file.hireId}/${crypto.randomUUID()}`
  let failed = false
  try {
    const sha256 = await sha256Hex(file.bytes.buffer)
    await env.FILES.put(key, file.bytes)
    await env.BACKUP.put(key, file.bytes)
    await env.DB.batch([
      event(env.DB, { hireId: file.hireId, actor: file.actor, action: file.action, fileId: id }, guard),
      env.DB.prepare(`INSERT INTO files (id,hire_id,operation_id,kind,name,type,size,sha256,object_key,added_by,added_at) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${guard.sql}`)
        .bind(id, file.hireId, file.operationId, file.kind, file.name, file.type, file.bytes.byteLength, sha256, key, file.actor, now(), ...guard.binds),
      ...after,
    ])
  } catch { failed = true }
  // Ask instead of trusting the reply: a batch whose answer was lost may have saved. If this throws too, the objects stay
  // until the hire is deleted, which clears everything under its id.
  if (await env.DB.prepare('SELECT 1 FROM files WHERE object_key=?').bind(key).first()) return true
  await Promise.allSettled([env.FILES.delete(key), env.BACKUP.delete(key)])
  if (failed) throw new Refused('unavailable')
  return false
}

/** Saves the packet and closes the link. False when the link was used, replaced, revoked or expired meanwhile. */
export function saveSubmission(env: Env, hireId: string, hash: string, submissionId: string, html: string, at: string): Promise<boolean> {
  const guard = hireIs(hireId, "h.status='waiting' AND h.token_hash=? AND h.link_expires_at>?", hash, at)
  return saveFile(env, { hireId, operationId: crypto.randomUUID(), kind: 'packet', name: `New hire packet ${at.slice(0, 10)}.html`, type: 'text/html',
    bytes: new TextEncoder().encode(html), actor: 'new hire', action: 'submit' }, guard, [
    env.DB.prepare(`UPDATE hires SET status='ready',submission_id=?,submitted_at=?,link_expires_at=NULL WHERE id=? AND ${guard.sql}`)
      .bind(submissionId, at, hireId, ...guard.binds)])
}

export async function saveUpload(env: Env, file: Omit<NewFile, 'action'>): Promise<HireFile> {
  const earlier = () => env.DB.prepare('SELECT * FROM files WHERE hire_id=? AND operation_id=? AND deleted_at IS NULL').bind(file.hireId, file.operationId).first<FileRow>()
  let row = await earlier()
  if (!row) {
    await saveFile(env, { ...file, action: 'upload' }, hireIs(file.hireId,
      "h.status<>'deleted' AND NOT EXISTS (SELECT 1 FROM files f WHERE f.hire_id=h.id AND f.operation_id=?)", file.operationId))
    row = await earlier()
  }
  if (!row) throw new Refused('conflict')
  return publicFile(row)
}

/** Logged first, marked last: a failure between them leaves the file listed, and asking again finishes the job. */
export async function deleteFile(env: Env, file: FileRow, actor: string, detail: string): Promise<void> {
  await logEvent(env.DB, { hireId: file.hire_id, fileId: file.id, actor, action: 'file_delete', detail })
  await env.FILES.delete(file.object_key)
  await env.BACKUP.delete(file.object_key)
  // File names often hold the person's name.
  await env.DB.prepare('UPDATE files SET deleted_at=?,name=kind WHERE id=? AND deleted_at IS NULL').bind(now(), file.id).run()
}

/** By prefix, so it also clears any object that an interrupted save left behind. */
export async function eraseObjects(env: Env, hireId: string): Promise<void> {
  for (const bucket of [env.FILES, env.BACKUP]) {
    let cursor: string | undefined
    do {
      const page = await bucket.list({ prefix: `${hireId}/`, cursor })
      if (page.objects.length) await bucket.delete(page.objects.map(object => object.key))
      cursor = page.truncated ? page.cursor : undefined
    } while (cursor)
  }
}
/** Same order as deleteFile. Refuses when a file arrived during the deletion; asking again removes that one too. */
export async function deleteHire(env: Env, hireId: string, actor: string, detail: string): Promise<void> {
  await logEvent(env.DB, { hireId, actor, action: 'delete', detail })
  const files = (await env.DB.prepare('SELECT count(*) n FROM files WHERE hire_id=?').bind(hireId).first<number>('n'))!
  await eraseObjects(env, hireId)
  const guard = hireIs(hireId, '(SELECT count(*) FROM files f WHERE f.hire_id=h.id)=?', files)
  await env.DB.batch([
    env.DB.prepare(`UPDATE files SET deleted_at=coalesce(deleted_at,?),name=kind WHERE hire_id=? AND ${guard.sql}`).bind(now(), hireId, ...guard.binds),
    env.DB.prepare(`UPDATE hires SET status='deleted',name='',position='',pay_rate='',pages='[]',uniform='{"shirts":0,"caps":0,"other":""}',
      token_hash=NULL,link_expires_at=NULL,submission_id=NULL WHERE id=? AND ${guard.sql}`).bind(hireId, ...guard.binds)])
  if ((await hireById(env.DB, hireId))?.status !== 'deleted') throw new Refused('delete_unfinished')
}
