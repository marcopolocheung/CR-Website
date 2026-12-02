import * as XLSX from 'xlsx'
import { problem, sourceNumber, type SalesSlot, type SourceIssue, type SourceResult } from './source-rows'

export * from './source-rows'

/** Header is the first row in the declared sheet range, matching the existing SheetJS reader. */
export function validateSalesWorkbook(wb: XLSX.WorkBook, slot: SalesSlot): SourceIssue[] {
  const issues: SourceIssue[] = []
  const sheetRows = (sheet: string, columns: string[], optional = false) => {
    const ws = wb.Sheets[sheet]
    if (!ws) {
      if (!optional) issues.push(problem('importValidation.sheet', { sheet }))
      return null
    }
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null, blankrows: true })
    const start = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']).s.r : 0
    const startColumn = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']).s.c : 0
    const headers = rows[0] ?? []
    const errors = Object.entries(ws).filter(([address, cell]) => !address.startsWith('!') && cell.t === 'e')
    if (errors.length) {
      for (const [address] of errors) {
        const cell = XLSX.utils.decode_cell(address)
        issues.push(problem('importValidation.number', { sheet, row: cell.r + 1, column: String(headers[cell.c - startColumn] ?? address) }))
      }
      return null
    }
    if (!rows.length || !rows.slice(1).some(row => row.some(v => v !== null && v !== ''))) {
      if (optional) return []
      issues.push(problem('importValidation.emptySheet', { sheet })); return null
    }
    let valid = true
    for (const column of columns) {
      const occurrences = headers.filter(value => value === column).length
      if (occurrences !== 1) {
        issues.push(problem(occurrences ? 'importValidation.duplicateColumn' : 'importValidation.column', { sheet, column })); valid = false
      }
    }
    if (!valid) return null
    return rows.slice(1).map((cells, index) => ({
      cells, row: start + index + 2,
      get: (column: string) => cells[headers.indexOf(column)],
    })).filter(record => record.cells.some(v => v !== null && v !== ''))
  }
  const numeric = (rows: NonNullable<ReturnType<typeof sheetRows>>, sheet: string, column: string) => {
    for (const record of rows) if (sourceNumber(record.get(column)) === null)
      issues.push(problem('importValidation.number', { sheet, row: record.row, column }))
  }
  const labels = (rows: NonNullable<ReturnType<typeof sheetRows>>, sheet: string, column: string) => {
    for (const record of rows) if (typeof record.get(column) !== 'string' || !String(record.get(column)).trim())
      issues.push(problem('importValidation.requiredCell', { sheet, row: record.row, column }))
  }
  const requireRow = (rows: NonNullable<ReturnType<typeof sheetRows>>, sheet: string, label: string, match: (value: typeof rows[number]) => boolean) => {
    const count = rows.filter(match).length
    if (count !== 1) issues.push(problem(count ? 'importValidation.duplicateRow' : 'importValidation.requiredRow', { sheet, label }))
  }
  const upper = (value: unknown) => typeof value === 'string' ? value.toUpperCase() : ''
  if (slot === 'general') {
    const revenue = sheetRows('Revenue summary', ['Total'])
    if (revenue) numeric(revenue, 'Revenue summary', 'Total')
    const payments = sheetRows('Payments summary', ['Payment type', 'Total'])
    if (payments) {
      numeric(payments, 'Payments summary', 'Total')
      labels(payments, 'Payments summary', 'Payment type')
      if (payments.some(row => upper(row.get('Payment type')) === 'CREDIT/DEBIT')) sheetRows('Payments summary', ['Payment type', 'Payment sub type', 'Total'])
      for (const row of payments) if (upper(row.get('Payment type')) === 'CREDIT/DEBIT' && !upper(row.get('Payment sub type')))
        issues.push(problem('importValidation.requiredCell', { sheet: 'Payments summary', row: row.row, column: 'Payment sub type' }))
      requireRow(payments, 'Payments summary', 'CASH', r => upper(r.get('Payment type')) === 'CASH')
      for (const sub of ['DISCOVER', 'AMEX', 'MASTERCARD', 'VISA']) {
        if (payments.filter(r => upper(r.get('Payment type')) === 'CREDIT/DEBIT' && upper(r.get('Payment sub type')) === sub).length > 1)
          issues.push(problem('importValidation.duplicateRow', { sheet: 'Payments summary', label: sub }))
      }
    }
    const discounts = sheetRows('Check Discounts', ['Discount', 'Amount'], true)
    if (discounts?.length) {
      numeric(discounts, 'Check Discounts', 'Amount')
      labels(discounts, 'Check Discounts', 'Discount')
      requireRow(discounts, 'Check Discounts', 'Total', r => r.get('Discount') === 'Total')
    }
    const voids = sheetRows('Void summary', ['Void amount'])
    if (voids) numeric(voids, 'Void summary', 'Void amount')
  } else {
    const sheet = 'Sales category summary'
    const rows = sheetRows(sheet, ['Sales category', 'Net sales', 'Tax amount'])
    if (rows) {
      labels(rows, sheet, 'Sales category')
      numeric(rows.filter(r => ['DRINK', 'FOOD'].includes(upper(r.get('Sales category'))) || (r.get('Net sales') !== null && r.get('Net sales') !== undefined && r.get('Net sales') !== '')), sheet, 'Net sales')
      numeric(rows.filter(r => r.get('Sales category') === 'Total' || (r.get('Tax amount') !== null && r.get('Tax amount') !== undefined && r.get('Tax amount') !== '')), sheet, 'Tax amount')
      requireRow(rows, sheet, 'DRINK', r => upper(r.get('Sales category')) === 'DRINK')
      requireRow(rows, sheet, 'FOOD', r => upper(r.get('Sales category')) === 'FOOD')
      requireRow(rows, sheet, 'Total', r => r.get('Sales category') === 'Total')
    }
  }
  return issues
}

export async function readSalesFile(file: Pick<File, 'name' | 'size' | 'arrayBuffer'>, slot: SalesSlot): Promise<SourceResult<XLSX.WorkBook>> {
  if (!file.size) return { value: null, issues: [problem('importValidation.empty')] }
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) return { value: null, issues: [problem('importValidation.salesType')] }
  try {
    const buffer = await file.arrayBuffer()
    const workbook = XLSX.read(buffer, { type: 'array' })
    const issues = validateSalesWorkbook(workbook, slot)
    const digest = await crypto.subtle.digest('SHA-256', buffer)
    const fingerprint = 'sha256:' + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2,'0')).join('')
    return { value: issues.length ? null : workbook, issues, fingerprint }
  } catch { return { value: null, issues: [problem('importValidation.unreadable')] } }
}
