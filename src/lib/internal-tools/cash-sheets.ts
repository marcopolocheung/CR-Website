import { isImportSnapshot, snapshotContext, type ImportSnapshot } from '../converter/import-snapshot'
import type { CashoutTotals } from '../cashout-store'
import { dayTotals } from '../cashout'
import { isCashoutDraftSheet, type CashoutDraftSheet } from './cashout-draft'
import { DRAFT_PREFIX, draftContextKey, draftKey, readDraft, type Draft, type DraftStorage } from './drafts'

/** The four cash sheets. Comparisons are printed or downloaded, never saved. */
export const CASH_SHEETS = ['cash-out', 'sales', 'hours', 'comparison'] as const
export type CashSheet = (typeof CASH_SHEETS)[number]
export const SAVED_SHEETS = ['cash-out', 'sales', 'hours'] as const
export type SavedSheet = (typeof SAVED_SHEETS)[number]
const TASKS: Record<string, SavedSheet> = { 'cash-out': 'cash-out', 'sales-import': 'sales', 'hours-import': 'hours' }

export type ReadyCashDraft = { state: 'ready'; key: string; raw: string } & (
  | { sheet: 'cash-out'; draft: Draft<CashoutDraftSheet> }
  | { sheet: 'sales' | 'hours'; draft: Draft<ImportSnapshot> })
export type CashDraft = ReadyCashDraft | { state: 'unreadable'; key: string; raw: string; sheet: SavedSheet }
export type CashDraftList = { state: 'available' | 'unavailable'; sources: CashDraft[] }

/** The task comes from the key alone; a payload can never move itself to another tool or day. */
function keySheet(key: string): SavedSheet | null {
  if (!key.startsWith(DRAFT_PREFIX)) return null
  const end = key.indexOf(':', DRAFT_PREFIX.length)
  try {
    const parts: unknown = JSON.parse(decodeURIComponent(key.slice(DRAFT_PREFIX.length, end === -1 ? undefined : end)))
    return Array.isArray(parts) && typeof parts[0] === 'string' && Object.hasOwn(TASKS, parts[0]) ? TASKS[parts[0]] : null
  } catch { return null }
}
/** Read-only: drafts are never upgraded, moved or removed here, and unreadable ones keep their original bytes. */
export function listCashDrafts(storage: Pick<DraftStorage, 'length' | 'key' | 'getItem'>): CashDraftList {
  const sources: CashDraft[] = []
  try {
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index), sheet = key && keySheet(key)
      if (!key || !sheet) continue
      const raw = storage.getItem(key)
      if (raw === null) continue
      if (sheet === 'cash-out') {
        const source = readDraft(key, raw, isCashoutDraftSheet)
        sources.push(source.state === 'ready' && draftKey(source.draft) === key && source.draft.context.businessDate
          ? { state: 'ready', key, raw, sheet, draft: source.draft } : { state: 'unreadable', key, raw, sheet })
      } else {
        const source = readDraft(key, raw, isImportSnapshot)
        sources.push(source.state === 'ready' && draftKey(source.draft) === key && source.draft.payload.kind === sheet
          && draftContextKey(snapshotContext(source.draft.payload)) === draftContextKey(source.draft.context)
          ? { state: 'ready', key, raw, sheet, draft: source.draft } : { state: 'unreadable', key, raw, sheet })
      }
    }
    return { state: 'available', sources }
  } catch { return { state: 'unavailable', sources } }
}

export type CashRow = { key: string; sheet: SavedSheet; status: 'saved' | 'draft'; store: string; start: string; end: string; name: string; updated: string }
export type CashFilter = { query: string; sheet: SavedSheet | ''; status: '' | 'saved' | 'draft'; store: string; from: string; to: string }
export const NO_CASH_FILTER: CashFilter = { query: '', sheet: '', status: '', store: '', from: '', to: '' }

export function draftRow({ key, sheet, draft }: ReadyCashDraft): CashRow {
  const { storeId, businessDate, period } = draft.context
  return { key, sheet, status: 'draft', store: storeId, start: businessDate ?? period!.start, end: businessDate ?? period!.end, name: draft.preparer, updated: draft.updatedAt }
}
/** True when a saved day has exactly this count's totals. It only groups the device copy; nothing is removed. */
export function matchesSavedDay(sheet: CashoutDraftSheet, totals: CashoutTotals | undefined): boolean {
  if (!totals) return false
  const own: CashoutTotals = dayTotals(sheet.am, sheet.pm, sheet.zReport, sheet.extraMoney)
  return (Object.keys(own) as (keyof CashoutTotals)[]).every(name => own[name] === totals[name])
}
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
/** Newest first. A row matches a date range when any of its days fall inside it. */
export function filterCashRows(rows: CashRow[], { query, sheet, status, store, from, to }: CashFilter): CashRow[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return rows.filter(row => (!sheet || row.sheet === sheet) && (!status || row.status === status) && (!store || row.store === store)
    && (!from || row.end >= from) && (!to || row.start <= to)
    && words.every(word => fold(`${row.name} ${row.store} ${row.start} ${row.end}`).includes(word)))
    .sort((a, b) => b.end.localeCompare(a.end) || b.updated.localeCompare(a.updated) || a.key.localeCompare(b.key))
}
