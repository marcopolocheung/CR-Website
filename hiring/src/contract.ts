// The agreement between the two Workers and their pages. Change this first.
import { z } from 'zod'
import type { Fetcher, R2Bucket, D1Database } from '@cloudflare/workers-types'

export type Env = {
  DB: D1Database; FILES: R2Bucket; BACKUP: R2Bucket; ASSETS: Fetcher
  /** Manager Worker only. A missing value refuses everyone. */
  TEAM_DOMAIN?: string; POLICY_AUD?: string; ALLOWED_EMAILS?: string
  /** Manager Worker: public address used to build one-time links. */
  NEWHIRE_ORIGIN?: string
  /** New-hire Worker only. */
  MANAGER_ORIGIN?: string; NOTIFY_TO?: string; NOTIFY_FROM?: string; RESEND_API_KEY?: string
}

export const TOKEN_HEADER = 'X-Hire-Token'
export const LINK_HOURS = 72
export const MAX_UPLOAD = 10 * 1024 * 1024
export const MAX_JSON = 64 * 1024

export const STORES = ['CR2', 'CR3'] as const
/** `rules` (rules and time clock) applies to everyone; the manager picks the rest. */
export const PAGES = ['rules', 'alcohol', 'uniform', 'cashier'] as const
export type Page = typeof PAGES[number]
export const LANGS = ['en', 'es'] as const
export type Lang = typeof LANGS[number]
/** waiting: link sent. ready: submitted, needs review. complete: reviewed. deleted: files erased, history kept. */
export type Status = 'waiting' | 'ready' | 'complete' | 'deleted'
/** packet is written only by the new-hire Worker. */
export const UPLOAD_KINDS = ['w4', 'id', 'other'] as const
export type FileKind = 'packet' | typeof UPLOAD_KINDS[number]
export const ORIENTATION = ['uniformCompany', 'uniformEmployee', 'uniformCare', 'uniformReturn', 'payDays', 'payRate', 'firstDay',
  'belongings', 'schedule', 'timeOff', 'jobDescription', 'clocking', 'termination'] as const

const text = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\p{Cc}]*$/u)
const optional = (max: number) => z.string().trim().max(max).regex(/^[^\p{Cc}]*$/u)
/** At least one letter, so a name of only punctuation or invisible characters is refused. */
const personName = (max: number) => text(max).regex(/\p{L}/u)
/** A real calendar day from this year to 2100; a half-typed year such as 0026 is refused. */
const dateFrom = (firstYear: number) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const day = new Date(`${value}T00:00:00Z`), year = Number(value.slice(0, 4))
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value && year >= firstYear && year <= 2100
})
/** Start and end dates. */
export const workDate = dateFrom(2000)
const beforeToday = (value: string) => value < new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date())
const operationId = z.uuid()
export const reason = text(300)

export const HireInput = z.strictObject({
  operationId, name: personName(120), store: z.enum(STORES), position: text(80), startDate: workDate,
  payRate: z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/),
  pages: z.array(z.enum(PAGES)).refine(list => list.includes('rules') && new Set(list).size === list.length),
  /** What the company issues; printed on the uniform agreement. */
  uniform: z.strictObject({ shirts: z.number().int().min(0).max(20), caps: z.number().int().min(0).max(20), other: optional(200) }),
})
export type HireInput = z.infer<typeof HireInput>

export const Submission = z.strictObject({
  operationId, lang: z.enum(LANGS),
  /** The version the person read. A mismatch is refused so nobody signs text they did not see. */
  policyVersion: text(40),
  info: z.strictObject({
    firstName: personName(60), middleInitial: optional(5), lastName: personName(60), address: text(160), city: text(80),
    state: z.string().regex(/^[A-Z]{2}$/), zip: z.string().regex(/^\d{5}(-\d{4})?$/), ssn: z.string().regex(/^\d{3}-\d{2}-\d{4}$/),
    phone: z.string().regex(/^\d{10}$/), birthday: dateFrom(1900).refine(beforeToday),
    maritalStatus: z.enum(['single', 'married', 'other']), dependents: z.number().int().min(0).max(20),
  }),
  /** Exactly one per assigned page. */
  signatures: z.array(z.strictObject({ page: z.enum(PAGES), read: z.literal(true), name: personName(120) })).min(1).max(PAGES.length),
})
export type Submission = z.infer<typeof Submission>

export const Review = z.strictObject({
  /** The hire's submittedAt as reviewed, so an old tab cannot complete a newer submission. */
  submittedAt: text(40),
  identityConfirmed: z.literal(true), w4Received: z.literal(true), i9OnPaper: z.literal(true),
  orientation: z.array(z.enum(ORIENTATION)).refine(list => new Set(list).size === ORIENTATION.length && list.length === ORIENTATION.length),
})

export type HireSummary = { id: string; name: string; store: typeof STORES[number]; position: string; startDate: string; status: Status
  linkExpiresAt: string | null; submittedAt: string | null; completedAt: string | null; createdAt: string }
export type HireDetail = HireSummary & { payRate: string; pages: Page[]; uniform: HireInput['uniform']; endDate: string | null
  /** Later of 3 years after start and 1 year after end; null until an end date is recorded. I-9 rule only. */
  i9DisposalDate: string | null
  completedBy: string | null; createdBy: string }
export type HireFile = { id: string; kind: FileKind; name: string; size: number; sha256: string; addedBy: string; addedAt: string }
export type HireEvent = { at: string; actor: string; action: string; fileId: string | null; detail: string }
export type PolicyText = { title: string; blocks: ({ type: 'h' | 'p'; text: string } | { type: 'table'; head: [string, string]; rows: [string, string][] })[]; agree: string }

/*
Errors are `{ error: code, fields?: string[] }`; fields are dotted paths such as `info.ssn` or `signatures.rules`.
Codes: invalid 400 · unauthorized 401 · forbidden 403 (login or Origin) · not_found 404 · link_invalid 410 (wrong, expired, replaced
or used, never says which) · conflict 409 (wrong status, or a newer submission) ·
delete_unfinished 409 (a file arrived during a hire delete; delete again) · policy_changed 409 · too_large 413 · bad_type 415 · unavailable 503.

NEW-HIRE WORKER (public; token in TOKEN_HEADER on both calls)
  POST /api/open    -> { hire: { name, store, position, startDate, payRate, pages, uniform }, policyVersion, policies: Record<Lang, Record<Page, PolicyText>> (assigned pages only) }
  POST /api/submit  Submission -> { ok: true }   Same operationId and link again -> { ok: true }, saved once.

MANAGER WORKER (Access on every request, pages and assets included)
  GET    /api/me                    -> { email }
  GET    /api/hires                 -> { hires: HireSummary[] }  newest first, deleted ones omitted
  POST   /api/hires                 HireInput -> { id, link, qr, expiresAt }   link and qr (an SVG string) appear once and are never stored.
                                    A repeated operationId returns conflict; reload the list and use New link.
  GET    /api/hires/:id             -> { hire: HireDetail, files: HireFile[], events: HireEvent[] }  logs `view`
  POST   /api/hires/:id/link        { reason } -> { link, qr, expiresAt }   from waiting or ready; ready means "needs changes"; returns to waiting
  POST   /api/hires/:id/revoke      {} -> { ok }        waiting only
  PUT    /api/hires/:id/files?kind=w4|id|other   raw bytes, X-Operation-Id: uuid, X-File-Name: encodeURIComponent(filename) -> { file: HireFile }   any status except deleted; repeat with same id saves once
  GET    /api/files/:id             packet: HTML in a CSP sandbox, inline; others: attachment. Logs `open` first or refuses.
  POST   /api/files/:id/delete      { reason } -> { ok }   uploads only, never packet
  POST   /api/hires/:id/complete    Review -> { ok }   ready only, submittedAt must be current, and a w4 file must exist
  POST   /api/hires/:id/end         { endDate } -> { ok }   complete only
  POST   /api/hires/:id/delete      { reason, confirmName } -> { ok }   erases files in both buckets, clears name and job details, keeps events.
                                    Repeat after delete_unfinished or unavailable; repeating once deleted clears the storage again.
Event actions: create link revoke submit notify_failed view open upload file_delete complete end delete.
file_delete and delete are logged before erasing, so a repeated attempt appears twice.
*/
