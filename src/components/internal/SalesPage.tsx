'use client'

import { useInternalLanguage } from './InternalLanguage'
import { PaperSheet, SheetLine, SheetRow, SignedCell, StoreMark, paperDate } from './SheetKit'
import { salesPage } from '@/lib/converter/sales-page'
import { importStore } from '@/lib/converter/import-snapshot'
import type { SalesReview } from '@/lib/converter/sales-review'
import { formatCents } from '@/lib/cashout'
import kit from './sheet-kit.module.css'

/** The workbook's REPORT page on paper. The downloaded workbook still calculates its own copy. */
export default function SalesPage({ review }: { review: SalesReview }) {
  const { t } = useInternalLanguage()
  const page = salesPage(review), { form } = review
  const money = (cents?: number) => <td className={kit.number}>{cents === undefined ? '' : formatCents(cents)}</td>
  const pair = (label: string, cents: number, strong = false) => <tr className={strong ? kit.strong : undefined}><th scope="row">{label}</th>{money(cents)}</tr>
  const dept = (label: string, lunch?: number, dinner?: number, total?: number, strong = false) =>
    <tr className={strong ? kit.strong : undefined}><th scope="row">{label}</th>{money(lunch)}{money(dinner)}{money(total)}</tr>
  return <PaperSheet title={t('sheets.sales.title')}>
    <div className={kit.visit} data-sales-page>
      <SheetRow><SheetLine label={t('sheets.paper.store')}><StoreMark store={importStore(form.location) ?? ''}/></SheetLine><SheetLine label={t('sheets.paper.date')}>{paperDate(form.date)}</SheetLine></SheetRow>
      <SheetRow><SheetLine label={t('sheets.paper.name')}>{`${form.firstName} ${form.lastName}`.trim()}</SheetLine></SheetRow>
    </div>
    <div className={kit.salesPage}>
      <div className={kit.scroll}><table className={kit.ruled}>
        <thead><tr><th scope="col">{t('sheets.sales.item')}</th><th scope="col" className={kit.number}>{t('sheets.sales.amount')}</th></tr></thead>
        <tbody>
          {pair(t('sheets.sales.totalDeposit'), page.deposit)}{pair('MC', page.mc)}{pair('VISA', page.visa)}{pair('DISCOVER', page.discover)}{pair('AE', page.amex)}{pair('UBER EATS', page.uber)}
          {pair(t('sheets.sales.debit'), page.debit, true)}
        </tbody>
      </table></div>
      <div className={kit.scroll} tabIndex={0} role="region" aria-label={t('sheets.sales.dept')}><table className={kit.ruled}>
        <thead><tr><th scope="col">{t('sheets.sales.dept')}</th><th scope="col" className={kit.number}>{t('sheets.sales.lunch')}</th><th scope="col" className={kit.number}>{t('sheets.sales.dinner')}</th><th scope="col" className={kit.number}>{t('sheets.sales.total')}</th></tr></thead>
        <tbody>
          {dept(t('sheets.sales.food'), page.lunch.food, page.dinner.food, page.lunch.food + page.dinner.food)}
          {dept(t('sheets.sales.drink'), page.lunch.drink, page.dinner.drink, page.lunch.drink + page.dinner.drink)}
          {dept(t('sheets.sales.uberFee'), undefined, page.uberFee)}
          {dept(t('sheets.sales.tax'), page.lunch.tax, page.dinner.tax, page.lunch.tax + page.dinner.tax)}
          <tr><th scope="row">{t('sheets.sales.over')}</th><SignedCell cents={page.lunch.over}/><SignedCell cents={page.dinner.over}/><SignedCell cents={page.over}/></tr>
          {dept('', page.lunch.total, page.dinner.total, page.credit, true)}
          {dept(t('sheets.sales.balance'), undefined, undefined, page.balance)}
        </tbody>
      </table></div>
      <div className={kit.scroll}><table className={kit.ruled}><tbody>
        {pair(t('sheets.sales.reading'), page.cashReading)}{pair(t('sheets.sales.depositLine'), page.deposit)}<tr className={kit.strong}><th scope="row">{t('sheets.sales.delta')}</th><SignedCell cents={page.delta}/></tr>
      </tbody></table></div>
      <div className={kit.scroll}><table className={kit.ruled}><tbody>
        {pair(t('sheets.sales.gross'), page.grossTotal)}{pair(t('sheets.sales.voids'), page.voids)}{pair(t('sheets.sales.discounts'), page.discounts)}{pair(t('sheets.sales.grossSales'), page.gross, true)}
        {pair(t('sheets.sales.uberGrubhub'), page.uberFee)}{pair(t('sheets.sales.total'), page.totalSales, true)}<tr><th scope="row">{t('sheets.sales.over')}</th><SignedCell cents={page.over}/></tr>
        {pair(t('sheets.sales.accounted'), page.accounted, true)}{pair(t('sheets.sales.accountedGap'), page.accountedDifference)}{pair(t('sheets.sales.turnIn'), page.debit, true)}
      </tbody></table></div>
    </div>
  </PaperSheet>
}
