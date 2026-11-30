import type { SalesReview } from './sales-review'

/**
 * The workbook's REPORT page for showing on screen; the downloaded workbook still calculates its own.
 * Values are whole cents. These follow the template's formulas (sales-page.test.ts compares them).
 */
export function salesPage({ metrics, form }: Pick<SalesReview, 'metrics' | 'form'>) {
  const cents = (value: number | undefined) => Math.round((value ?? 0) * 100)
  const typed = (value: string) => cents(value ? Number(value) : 0)
  const m = (cell: string) => cents(metrics[cell])
  const amOver = typed(form.amOverShort), pmOver = typed(form.pmOverShort)
  const deposit = typed(form.amDeposit) + typed(form.pmDeposit) // D9
  const cards = { mc: m('C12'), visa: m('C13'), discover: m('C10'), amex: m('C11'), uber: m('C14') }
  const debit = deposit + cards.mc + cards.visa + cards.discover + cards.amex + cards.uber // C20
  const uberFee = m('C15')
  const lunch = { food: m('C18'), drink: m('C19'), tax: m('C20'), over: amOver, total: 0 }
  const dinner = { food: m('C21'), drink: m('C22'), tax: m('C23'), over: pmOver, total: 0 }
  lunch.total = lunch.food + lunch.drink + lunch.tax + lunch.over // F20
  dinner.total = dinner.food + dinner.drink - uberFee + dinner.tax + dinner.over // G20
  const credit = lunch.total + dinner.total // H20
  const grossTotal = m('C8') + m('C16') + m('C17') // H23
  const gross = grossTotal - (m('C17') + m('C16')) // H26
  const totalSales = gross - uberFee, over = amOver + pmOver
  return {
    deposit, ...cards, debit, uberFee, lunch, dinner, credit, balance: credit - debit, // J20
    cashReading: m('C9'), delta: deposit - m('C9'),
    grossTotal, voids: m('C17'), discounts: m('C16'), gross, totalSales, over,
    accounted: totalSales + over, accountedDifference: totalSales + over - credit, // H30, J30
  }
}
