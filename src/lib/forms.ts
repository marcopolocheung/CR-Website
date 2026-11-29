import { DIGITAL_FORM_TYPES } from './digital-forms'

/** Blank paper forms served from public/internal/forms. `digital` is the form type staff can fill out on screen instead. */
export const BLANK_FORMS: readonly { title: string; file: string; digital?: SavedFormType }[] = [
  { title: 'Hiring application', file: 'hiring-application.xlsx' },
  { title: 'New hire packet', file: 'new-hire.pdf' },
  { title: 'Payroll change request', file: 'payroll-change-request.pdf', digital: 'payroll-change-request' },
  { title: 'Pay rate increase application', file: 'pay-rate-increase.xlsx', digital: 'pay-rate-increase' },
  { title: 'Paycheck deduction approval (drawer short)', file: 'paycheck-deduction-approval.docx' },
  { title: 'Employee write-up (corrective action)', file: 'employee-write-up.xlsx', digital: 'write-up' },
  { title: 'Injury report', file: 'injury-report.pdf', digital: 'injury-report' },
  { title: 'Customer complaint form', file: 'customer-complaint.xlsx', digital: 'customer-complaint' },
  { title: 'Daily cash difference record', file: 'daily-cash-difference.xlsx' },
  { title: 'CR3 inventory list', file: 'cr3-inventory-list.xlsx' },
  { title: 'CR3 daily preparation list', file: 'cr3-daily-prep-list.xlsx' },
]

export const blankFormHref = (basePath: string, file: string) => `${basePath}/internal/forms/${file}`
/** First-page picture made by scripts/build-form-previews.py. */
export const blankFormPreview = (basePath: string, file: string) => `${basePath}/internal/form-previews/${file}.webp`

/** Every saved form type shares one list row shape so the forms list can search them together. */
export const SAVED_FORM_TYPES = ['write-up', ...DIGITAL_FORM_TYPES] as const
export type SavedFormType = (typeof SAVED_FORM_TYPES)[number]
export type SavedFormRow = { type: SavedFormType; id: string; date: string; employee: string; label: string; store?: string }
export type SavedFormFilter = { query: string; type: SavedFormType | ''; status: '' | 'saved' | 'draft'; store: string; from: string; to: string }
export const NO_FILTER: SavedFormFilter = { query: '', type: '', status: '', store: '', from: '', to: '' }

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

/** Keeps the server's order (newest date first, then employee); dates compare as ISO strings. */
export function filterSavedForms(rows: SavedFormRow[], { query, type, store, from, to }: SavedFormFilter): SavedFormRow[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return rows.filter(row => {
    if (type && row.type !== type) return false
    if (store && row.store !== store) return false
    if (from && row.date < from) return false
    if (to && row.date > to) return false
    const text = fold(`${row.employee} ${row.label} ${row.store ?? ''} ${row.date}`)
    return words.every(word => text.includes(word))
  })
}

export const isFiltered = (filter: SavedFormFilter) => Object.values(filter).some(Boolean)
