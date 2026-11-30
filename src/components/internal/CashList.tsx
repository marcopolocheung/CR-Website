'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useInternalLanguage } from './InternalLanguage'
import { EmptyState, focusField } from './Feedback'
import { Button } from './ui/controls'
import { Icon } from './ui/Icon'
import { downloadDraftSource } from './DraftChooser'
import { paperDate, STORE_KEY } from './SheetKit'
import { CASHOUT_STORES, fetchCashoutHistory, type CashoutDay, type CashoutStore } from '@/lib/cashout-store'
import { formatCents } from '@/lib/cashout'
import { StoreAuthError } from '@/lib/schedule-store'
import { snapshotPeriod } from '@/lib/converter/import-history'
import { getHistory, type ImportHistoryRecord } from '@/lib/converter/import-api'
import { businessDate, type StoreId } from '@/lib/internal-tools/contracts'
import { useImportAccess } from './useImportAccess'
import { draftRow, filterCashRows, listCashDrafts, matchesSavedDay, NO_CASH_FILTER, SAVED_SHEETS, type CashDraftList, type CashFilter, type CashRow, type ReadyCashDraft } from '@/lib/internal-tools/cash-sheets'
import styles from './forms-list.module.css'

type Day = CashoutDay & { store: CashoutStore }
const STATUSES = ['', 'saved', 'draft'] as const
const base = (process.env.NEXT_PUBLIC_BASE_PATH ?? '').replace(/\/$/, '')

/** Device drafts, the last 30 saved cash days, and reports saved or found since the page opened, with one search. */
export default function CashList({ token, shown, busy, filter, setFilter, reports, onFound, onExpired, onOpenDay, onOpenReport, onResume, onLegacy }: {
  token: string; shown: boolean; busy: boolean; filter: CashFilter; setFilter: (update: (filter: CashFilter) => CashFilter) => void; reports: ImportHistoryRecord[]
  onFound: (records: ImportHistoryRecord[]) => void; onExpired: () => void; onOpenDay: (store: CashoutStore, date: string) => void; onOpenReport: (record: ImportHistoryRecord) => void; onResume: (draft: ReadyCashDraft) => void; onLegacy: () => void
}) {
  const { t } = useInternalLanguage()
  const [device, setDevice] = useState<CashDraftList | null>(null), [legacy, setLegacy] = useState(false)
  const [days, setDays] = useState<Day[] | null>(null), [loading, setLoading] = useState(false), [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0), request = useRef(0)
  const change = (patch: Partial<CashFilter>) => setFilter(current => ({ ...current, ...patch }))
  const readDevice = useCallback(() => {
    try { setDevice(listCashDrafts(localStorage)); setLegacy(localStorage.getItem('cr-cash-out') !== null) }
    catch { setDevice({ state: 'unavailable', sources: [] }) }
  }, [])
  useEffect(() => {
    if (!shown) return
    readDevice(); window.addEventListener('storage', readDevice)
    return () => window.removeEventListener('storage', readDevice)
  }, [shown, revision, readDevice])
  useEffect(() => { setDays(null) }, [token])
  useEffect(() => {
    if (!shown || !token) return
    const at = ++request.current, today = new Date().toLocaleDateString('en-CA')
    setLoading(true); setFailed(false)
    Promise.all(CASHOUT_STORES.map(async store => (await fetchCashoutHistory(store, today, token)).map(day => ({ ...day, store }))))
      .then(all => { if (at === request.current) setDays(all.flat()) })
      .catch(caught => { if (at !== request.current) return; if (caught instanceof StoreAuthError) onExpired(); else setFailed(true) })
      .finally(() => { if (at === request.current) setLoading(false) })
    return () => { request.current++ }
  }, [shown, token, revision, onExpired])

  const ready = device?.sources.filter((source): source is ReadyCashDraft => source.state === 'ready') ?? []
  const unreadable = device?.sources.filter(source => source.state === 'unreadable') ?? []
  const savedCopy = (source: ReadyCashDraft) => source.sheet === 'cash-out'
    && matchesSavedDay(source.draft.payload, days?.find(day => day.store === source.draft.context.storeId && day.date === source.draft.context.businessDate)?.totals)
  const copies = ready.filter(savedCopy), drafts = ready.filter(source => !savedCopy(source))
  const rows: CashRow[] = [
    ...drafts.map(draftRow),
    ...(days ?? []).map(day => ({ key: `day:${day.store}:${day.date}`, sheet: 'cash-out' as const, status: 'saved' as const, store: day.store, start: day.date, end: day.date, name: '', updated: day.updatedAt })),
    ...reports.map(record => ({ key: `report:${record.id}`, sheet: record.data.kind, status: 'saved' as const, store: record.storeId, ...snapshotPeriod(record.data.snapshot), name: record.data.reviewedBy, updated: record.createdAt })),
  ]
  const visible = filterCashRows(rows, filter)
  const known = filter.status === 'draft' ? !!device : !!days
  const filtered = Object.values(filter).some(Boolean)
  const dates = (row: CashRow) => row.start === row.end ? paperDate(row.start) : `${paperDate(row.start)} – ${paperDate(row.end)}`
  const resume = (source: ReadyCashDraft) => <div className={styles.rowActions}>
    <Button disabled={busy} onClick={() => onResume(source)}>{t('formsDrafts.resume')}</Button>
    <Button variant="quiet" onClick={() => downloadDraftSource(source.raw)}>{t('formsDrafts.download')}</Button>
  </div>
  const openSaved = (row: CashRow) => {
    const report = reports.find(record => `report:${record.id}` === row.key)
    if (report) onOpenReport(report)
    else onOpenDay(row.store as CashoutStore, row.start)
  }
  return <section aria-labelledby="cash-list-title" className={styles.library}>
    <h2 id="cash-list-title" className="sr-only">{t('sheets.saved')}</h2>
    <div role="group" aria-label={t('forms.status')} className={styles.statuses}>{STATUSES.map(status =>
      <button key={status} type="button" data-cash-status={status || 'all'} aria-pressed={filter.status === status} onClick={() => change({ status })}>{t(`forms.status.${status || 'all'}`)}</button>)}</div>
    <div className={styles.filters}>
      <div><label htmlFor="cash-list-search">{t('sheets.search')}</label><input id="cash-list-search" type="search" value={filter.query} onChange={event => change({ query: event.target.value })}/></div>
      <div><label htmlFor="cash-list-sheet">{t('sheets.kind')}</label><select id="cash-list-sheet" value={filter.sheet} onChange={event => change({ sheet: event.target.value as CashFilter['sheet'] })}><option value="">{t('sheets.all')}</option>{SAVED_SHEETS.map(sheet => <option key={sheet} value={sheet}>{t(`sheets.type.${sheet}`)}</option>)}</select></div>
      <div><label htmlFor="cash-list-store">{t('common.store')}</label><select id="cash-list-store" value={filter.store} onChange={event => change({ store: event.target.value })}><option value="">{t('formsDrafts.allStores')}</option><option>CR2</option><option>CR3</option></select></div>
      <div><label htmlFor="cash-list-from">{t('forms.from')}</label><input id="cash-list-from" type="date" value={filter.from} max={filter.to || undefined} onChange={event => change({ from: event.target.value })}/></div>
      <div><label htmlFor="cash-list-to">{t('forms.to')}</label><input id="cash-list-to" type="date" value={filter.to} min={filter.from || undefined} onChange={event => change({ to: event.target.value })}/></div>
    </div>
    <ReportFinder token={token} onFound={(records, query) => {
      onFound(records)
      // Show exactly what was found, whatever was filtered before.
      if (records.length) setFilter(() => ({ ...NO_CASH_FILTER, sheet: query.kind, status: 'saved', store: query.store, from: query.start, to: query.end }))
    }}/>
    <div className={styles.summary}>
      <p role="status" aria-live="polite">{known ? t('forms.count', { shown: visible.length, total: rows.length }) : loading ? t('common.loading') : ''}</p>
      <div className={styles.rowActions}>
        {filtered && <Button onClick={() => { setFilter(() => NO_CASH_FILTER); focusField('cash-list-search') }}>{t('forms.clearFilters')}</Button>}
        <Button disabled={loading} onClick={() => setRevision(value => value + 1)}>{t('formsWorkspace.refresh')}</Button>
      </div>
    </div>
    {failed && filter.status !== 'draft' && <div role="alert" className={styles.failure}><p>✕ {t('sheets.loadFailed')}</p><Button onClick={() => setRevision(value => value + 1)}>{t('forms.retry')}</Button></div>}
    {device?.state === 'unavailable' && <p role="alert" className={styles.failure}>{t('formsDrafts.unavailable')}</p>}
    {legacy && <div className={styles.note}><p>{t('sheets.legacy')}</p><Button onClick={onLegacy}>{t('sheets.legacyOpen')}</Button></div>}
    {known && !visible.length && <EmptyState message={{ key: rows.length ? 'sheets.noMatches' : 'sheets.none' }}/>}
    {visible.length > 0 && <div className={styles.table}><table>
      <thead><tr><th>{t('forms.colDate')}</th><th>{t('forms.colStatus')}</th><th>{t('sheets.kind')}</th><th>{t('sheets.colName')}</th><th>{t('sheets.colDetails')}</th><th><span className="sr-only">{t('forms.colActions')}</span></th></tr></thead>
      <tbody>{visible.map(row => {
        const draft = row.status === 'draft' ? drafts.find(source => source.key === row.key) : undefined
        const day = days?.find(item => row.key === `day:${item.store}:${item.date}`)
        return <tr key={row.key} data-form-status={row.status} data-cash-row={row.sheet}>
          <td className={styles.date}>{dates(row)}<span>{row.store}</span></td>
          <td><span className={styles.status}><Icon name={draft ? 'clock' : 'check'} size={18}/>{t(`forms.status.${row.status}`)}</span></td>
          <td>{t(`sheets.type.${row.sheet}`)}</td>
          <td>{row.name}</td>
          <td>{draft ? t('formsDrafts.updated', { time: new Date(row.updated).toLocaleString() }) : day ? t('sheets.deposit', { amount: formatCents(day.totals.deposit) }) : reports.find(record => `report:${record.id}` === row.key)?.data.output.filename}</td>
          <td>{draft ? resume(draft) : <div className={styles.rowActions}><Button disabled={busy} aria-label={t('sheets.openNamed', { type: t(`sheets.type.${row.sheet}`), store: row.store, date: dates(row) })} onClick={() => openSaved(row)}>{t('forms.open')}</Button>
            {row.sheet !== 'cash-out' && <a className="inline-flex min-h-12 items-center underline" aria-label={t('sheets.reportFilesNamed', { type: t(`sheets.type.${row.sheet}`), store: row.store, date: dates(row) })}
              href={`${base}/internal/import-history?${new URLSearchParams({ store: row.store, kind: row.sheet, start: row.start, end: row.end })}`}>{t('sheets.reportFiles')}</a>}</div>}</td>
        </tr>
      })}</tbody>
    </table></div>}
    {drafts.length > 0 && filter.status !== 'saved' && <p className={styles.note}>{t('formsDrafts.deviceOnly')}</p>}
    {filter.status !== 'draft' && <div className={styles.note}><p>{t('sheets.window')}</p>
      <div className={styles.rowActions}><a className="inline-flex min-h-12 items-center underline" href={`${base}/internal/cash-history`}>{t('sheets.findDays')}</a></div></div>}
    {copies.length > 0 && <details data-cash-copies><summary>{t('sheets.sameTotals', { count: copies.length })}</summary><ul className={styles.rows}>{copies.map(source => <li key={source.key}>
      <h3>{source.draft.context.storeId} · {paperDate(source.draft.context.businessDate!)}</h3><p>{source.draft.preparer} · {t('formsDrafts.updated', { time: new Date(source.draft.updatedAt).toLocaleString() })}</p>{resume(source)}
    </li>)}</ul></details>}
    {unreadable.length > 0 && <details data-cash-recovery><summary>{t('sheets.unreadable', { count: unreadable.length })}</summary><p>{t('sheets.unreadableHelp')}</p><ul className={styles.rows}>{unreadable.map(source => <li key={source.key}>
      <h3>{t(`sheets.type.${source.sheet}`)}</h3><code>{source.key}</code><Button onClick={() => downloadDraftSource(source.raw)}>{t('formsDrafts.download')}</Button>
    </li>)}</ul></details>}
  </section>
}

type ReportQuery = { kind: 'sales' | 'hours'; store: StoreId; start: string; end: string }
/** The server looks saved reports up by their exact store and dates, so all of them are required. */
function ReportFinder({ token, onFound }: { token: string; onFound: (records: ImportHistoryRecord[], query: ReportQuery) => void }) {
  const { t } = useInternalLanguage(), failureKey = useImportAccess()
  const [query, setQuery] = useState<{ kind: ReportQuery['kind']; store: StoreId | ''; start: string; end: string }>(() => {
    let store: StoreId | '' = ''
    try { store = CASHOUT_STORES.find(value => value === localStorage.getItem(STORE_KEY)) ?? '' } catch { /* asks instead */ }
    return { kind: 'sales', store, start: '', end: '' }
  })
  const [busy, setBusy] = useState(false), [more, setMore] = useState<{ query: ReportQuery; cursor: string } | null>(null), [status, setStatus] = useState<{ text: string; failed?: boolean } | null>(null)
  const request = useRef(0)
  useEffect(() => () => { request.current++ }, [])
  const sales = query.kind === 'sales', end = sales ? query.start : query.end
  const reversed = !sales && !!query.start && !!query.end && query.start > query.end
  // A changed question drops any answer still on its way.
  const change = (patch: Partial<typeof query>) => { request.current++; setBusy(false); setMore(null); setStatus(null); setQuery(current => ({ ...current, ...patch })) }
  async function find(next: ReportQuery, cursor = '') {
    if (busy) return
    const at = ++request.current
    setBusy(true); setStatus(null)
    try {
      const page = await getHistory(next.store, next.kind, next.start, next.end, token, cursor)
      if (at !== request.current) return
      setMore(page.nextCursor ? { query: next, cursor: page.nextCursor } : null)
      setStatus({ text: page.records.length || cursor ? t('sheets.found', { count: page.records.length }) : t('sheets.foundNone') })
      onFound(page.records, next)
    } catch (error) { if (at === request.current) setStatus({ text: t(failureKey(error) as 'importApi.unavailable'), failed: true }) }
    finally { if (at === request.current) setBusy(false) }
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    if (query.store && businessDate(query.start) && businessDate(end) && !reversed) void find({ kind: query.kind, store: query.store, start: query.start, end })
  }
  return <details data-report-finder><summary>{t('sheets.findReports')}</summary>
    <p>{t('sheets.findHelp')}</p>
    <form onSubmit={submit}>
      <div className={styles.filters}>
        <div><label htmlFor="report-find-kind">{t('sheets.kind')}</label><select id="report-find-kind" value={query.kind} onChange={event => change({ kind: event.target.value as ReportQuery['kind'] })}><option value="sales">{t('sheets.type.sales')}</option><option value="hours">{t('sheets.type.hours')}</option></select></div>
        <div><label htmlFor="report-find-store">{t('common.store')}</label><select id="report-find-store" required value={query.store} onChange={event => change({ store: event.target.value as StoreId })}><option value="">{t('files.chooseStore')}</option>{CASHOUT_STORES.map(store => <option key={store}>{store}</option>)}</select></div>
        <div><label htmlFor="report-find-start">{t(sales ? 'common.date' : 'imports.startDate')}</label><input id="report-find-start" type="date" required value={query.start} onChange={event => change({ start: event.target.value })}/></div>
        {!sales && <div><label htmlFor="report-find-end">{t('imports.endDate')}</label><input id="report-find-end" type="date" required min={query.start || undefined} value={query.end} aria-invalid={reversed || undefined} aria-describedby={reversed ? 'report-find-error' : undefined} onChange={event => change({ end: event.target.value })}/>
          {reversed && <p id="report-find-error" role="alert">{t('sheets.period')}</p>}</div>}
      </div>
      <div className={styles.rowActions}><Button type="submit" data-report-find busy={busy}>{t('sheets.find')}</Button>
        {more && <Button data-report-more disabled={busy} onClick={() => void find(more.query, more.cursor)}>{t('importHistory.more')}</Button>}</div>
    </form>
    <p role={status?.failed ? 'alert' : 'status'} data-report-status>{status?.text}</p>
  </details>
}
