import type { TranslationKey } from '../internal-tools/i18n'

// SheetJS-free half of the import validators. The import snapshot checks in
// the always-loaded internal layout need only these, so keeping SheetJS out
// of this module keeps about 360 KB of spreadsheet code off pages that never
// read a spreadsheet. validation.ts re-exports everything here.

export type SalesSlot = 'general' | 'lunch' | 'dinner'
export type SourceIssue = { key: TranslationKey; params?: Record<string, string | number> }
export type SourceResult<T> = { value: T | null; issues: SourceIssue[]; fingerprint?: string }
export class SourceValidationError extends Error {
  constructor(public issues: SourceIssue[]) { super('Source validation failed'); this.name = 'SourceValidationError' }
}
export const problem = (key: TranslationKey, params?: SourceIssue['params']): SourceIssue => ({ key, params })
export const HOURS_COLUMNS = ['Employee External Id', 'Employee', 'Job Title', 'In Date', 'Out Date', 'Total Hours', 'Regular Hours', 'Overtime Hours'] as const
export type HoursRow = Record<(typeof HOURS_COLUMNS)[number], string> & { __sourceRow?: number }

/** Preserve the supported USD syntax; never turn blank/malformed cells into zero. */
export function sourceNumber(value: unknown, money = true): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string' || !value.trim()) return null
  const text = value.trim()
  const pattern = money
    ? /^[+-]?\$?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)$/
    : /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/
  if (!pattern.test(text)) return null
  const parsed = Number(text.replace(/[$,]/g, ''))
  return Number.isFinite(parsed) ? parsed : null
}

// This validates source timestamps only; it does not assign a business date,
// filter periods, split overnight shifts or recalculate regular/overtime hours.
function validSourceDate(value: string): boolean {
  if (!value.trim() || !Number.isFinite(Date.parse(value))) return false
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:\D|$)/.exec(value)
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\D|$)/.exec(value)
  if (!iso && !us) return true // retain other formats already understood by the existing reader
  const [year, month, day] = iso ? [+iso[1], +iso[2], +iso[3]] : [+us![3], +us![1], +us![2]]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** Row numbers are CSV record numbers, counting the header and empty records. */
export function validateHoursRows(records: unknown[][], parserErrors: { code: string; row?: number }[] = [], review = false): SourceResult<HoursRow[]> {
  const issues: SourceIssue[] = parserErrors.map(error => problem('importValidation.csv', { row: (error.row ?? 0) + 1, code: error.code }))
  const nonempty = records.some(row => row.some(value => String(value ?? '').trim()))
  if (!nonempty) return { value: null, issues: [problem('importValidation.empty')] }
  const headers = (records[0] ?? []).map(value => String(value ?? ''))
  if (!HOURS_COLUMNS.some(column => headers.includes(column))) return { value: null, issues: [...issues, problem('importValidation.hoursReport')] }
  for (const column of HOURS_COLUMNS) {
    const count = headers.filter(value => value === column).length
    if (count !== 1) issues.push(problem(count ? 'importValidation.csvDuplicateColumn' : 'importValidation.csvColumn', { column }))
  }
  if (issues.length) return { value: null, issues }
  let malformed = false
  const rows: HoursRow[] = []
  records.slice(1).forEach((cells, index) => {
    if (cells.every(value => !String(value ?? '').trim())) return
    const row = index + 2
    if (cells.length !== headers.length) { malformed = true; issues.push(problem('importValidation.csvWidth', { row })) }
    const record: HoursRow = Object.fromEntries(HOURS_COLUMNS.map(column => [column, String(cells[headers.indexOf(column)] ?? '')])) as Record<(typeof HOURS_COLUMNS)[number], string>
    for (const column of ['Employee External Id', 'Employee'] as const) {
      if (!record[column].trim()) issues.push(problem('importValidation.csvRequired', { row, column }))
    }
    for (const column of ['Total Hours', 'Regular Hours', 'Overtime Hours'] as const) {
      if (sourceNumber(record[column], false) === null) issues.push(problem('importValidation.csvNumber', { row, column }))
    }
    for (const column of ['In Date', 'Out Date'] as const) {
      if (!validSourceDate(record[column])) issues.push(problem('importValidation.csvDate', { row, column }))
    }
    if (review) record.__sourceRow = row
    rows.push(record)
  })
  if (!rows.length) issues.push(problem('importValidation.noRows'))
  return { value: malformed || !rows.length || (!review && issues.length) ? null : rows, issues }
}
