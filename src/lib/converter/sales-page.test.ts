import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import ExcelJS from 'exceljs'
import { salesPage } from './sales-page'

const form = { firstName: '', lastName: '', day: '', date: '', location: '', amDeposit: '200.10', pmDeposit: '34.56', amOverShort: '0.25', pmOverShort: '-5' }
const metrics = { C8: 1234.56, C9: 234.56, C10: 11.11, C11: 22.22, C12: 33.33, C13: 900.01, C16: 10.5, C17: 12.34, C18: 500, C19: 23.45, C20: 43.19, C21: 600, C22: 50, C23: 53.63 }

test('the on-screen sales page matches independently worked figures, to the cent', () => {
  const page = salesPage({ metrics, form })
  assert.deepEqual(page, {
    deposit: 23466, mc: 3333, visa: 90001, discover: 1111, amex: 2222, uber: 0, debit: 120133, uberFee: 0,
    lunch: { food: 50000, drink: 2345, tax: 4319, over: 25, total: 56689 },
    dinner: { food: 60000, drink: 5000, tax: 5363, over: -500, total: 69863 },
    credit: 126552, balance: 6419, cashReading: 23456, delta: 10,
    grossTotal: 125740, voids: 1234, discounts: 1050, gross: 123456, totalSales: 123456, over: -475, accounted: 122981, accountedDifference: -3571,
  })
  const blank = salesPage({ metrics, form: { ...form, amDeposit: '', pmDeposit: '', amOverShort: '', pmOverShort: '' } })
  assert.equal(blank.deposit, 0); assert.equal(blank.over, 0); assert.equal(blank.delta, -23456)
})

test('the workbook REPORT formulas this page follows have not changed', async () => {
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(await readFile('public/internal/daily-sales-template.xlsx') as unknown as ArrayBuffer)
  const expected: Record<string, string> = {
    C6: 'C24', C11: 'DATAINPUT!C12', C12: 'DATAINPUT!C13', C13: 'DATAINPUT!C10', C14: 'DATAINPUT!C11', C15: 'DATAINPUT!C14', C20: 'SUM(C6:C19)',
    F6: 'DATAINPUT!C18', F7: 'DATAINPUT!C19', G6: 'DATAINPUT!C21', G7: 'DATAINPUT!C22', G14: 'DATAINPUT!C15', G15: 'DATAINPUT!C25',
    F17: 'DATAINPUT!C20', G17: 'DATAINPUT!C23', F19: 'DATAINPUT!C6', G19: 'DATAINPUT!C7', F20: 'SUM(F6:F9,F12)-F13-F14-F15+F17+F19', G20: 'SUM(G6:G9,G12)-G13-G14-G15+G17+G19',
    H20: 'F20+G20', J20: 'H20-C20', C23: 'DATAINPUT!C9', C24: 'DATAINPUT!D9', C25: 'C24-C23', H23: 'DATAINPUT!C8+DATAINPUT!C16+DATAINPUT!C17',
    H24: 'DATAINPUT!C17', H25: 'DATAINPUT!C16', H26: 'H23-SUM(H24:H25)', H27: 'DATAINPUT!C15', H28: 'H26-H27', H30: 'H28+H29', J30: 'H30-H20', H31: 'C20',
  }
  const report = book.getWorksheet('REPORT')!, input = book.getWorksheet('DATAINPUT')!
  for (const [cell, formula] of Object.entries(expected)) assert.equal(report.getCell(cell).formula, formula, cell)
  assert.equal(input.getCell('D9').formula, 'SUM(C4,C5)')
  // Cells the app never fills must stay empty or zero in the template, as the page assumes.
  for (const cell of ['C14', 'C15', 'C25']) assert.ok(!input.getCell(cell).value, cell)
  for (const cell of ['F8', 'F9', 'F12', 'F13', 'F14', 'F15', 'G8', 'G9', 'G12', 'G13', 'C7', 'C8', 'C9', 'C10', 'C16', 'C17', 'C18', 'C19']) assert.ok(!String(report.getCell(cell).value ?? '').trim(), cell)
})
