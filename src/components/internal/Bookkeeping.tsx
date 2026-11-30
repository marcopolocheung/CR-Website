'use client'
import { usePathname } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { useManagerSession } from './ManagerSession'
import { useWorkspaceVisible, WorkspaceVisibility } from './WorkspaceVisibility'
import { useWorkTransitions } from './NavigationProtection'
import { useImportResumeTransition } from './ImportResumeTransition'
import { useShellTask } from './ShellTask'
import { useInternalLanguage } from './InternalLanguage'
import { useConfirmation } from './Feedback'
import CashOut, { CodeGate } from './CashOut'
import CashList from './CashList'
import CashStart, { type SheetStart } from './CashStart'
import SavedCashDay from './SavedCashDay'
import SalesConverter from './SalesConverter'
import ScheduledActualReport from './ScheduledActualReport'
import HoursConverter from './HoursConverter'
import { Modal, StillOpen } from './SheetKit'
import { InternalTheme } from './ui/Theme'
import { Button } from './ui/controls'
import { fetchCashoutSnapshot, type CashoutStore } from '@/lib/cashout-store'
import { importStore } from '@/lib/converter/import-snapshot'
import { workbookBytes } from '@/lib/converter/workbook-output'
import type { ImportHistoryRecord } from '@/lib/converter/import-api'
import { CASH_SHEETS, NO_CASH_FILTER, type CashSheet, type ReadyCashDraft } from '@/lib/internal-tools/cash-sheets'
import type { TranslationKey } from '@/lib/internal-tools/i18n'
import styles from './forms-workspace.module.css'
import kit from './sheet-kit.module.css'

type Pane = 'sheets' | 'saved' | 'day' | CashSheet
/** `#cash-out` is the menu link and opens the cards; an open count uses `#count`. */
const HASH: Record<Pane, string> = { sheets: 'cash-out', saved: 'saved', day: 'saved', 'cash-out': 'count', sales: 'sales', hours: 'hours', comparison: 'comparison' }
const CLOSED: Record<CashSheet, string | null> = { 'cash-out': null, sales: null, hours: null, comparison: null }
const IMPORT_SCOPES = ['sales', 'hours'] as const

/** Cash sheets follow the Forms steps: pick a card, enter the basics, fill in, review, then save or download. */
export default function Bookkeeping() {
  const { t } = useInternalLanguage(), pathname = usePathname(), visible = useWorkspaceVisible()
  const session = useManagerSession(), { token, unlock, expire } = session
  const transitions = useWorkTransitions(), confirmation = useConfirmation(), imports = useImportResumeTransition()
  const [pane, setPane] = useState<Pane>('sheets'), [open, setOpen] = useState(CLOSED), openRef = useRef(open)
  const [starting, setStarting] = useState<CashSheet | 'choose' | null>(null)
  const [starts, setStarts] = useState<Partial<Record<CashSheet, SheetStart>>>({})
  const [filter, setFilter] = useState(NO_CASH_FILTER), [reports, setReports] = useState<ImportHistoryRecord[]>([])
  const [day, setDay] = useState<{ store: CashoutStore; date: string } | null>(null)
  const [resume, setResume] = useState<ReadyCashDraft | null>(null), [damaged, setDamaged] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useShellTask('bookkeeping', { onLock: token ? expire : undefined })

  const show = useCallback((next: Pane) => {
    setPane(next); setStarting(null); setDamaged(false)
    if (window.location.hash !== `#${HASH[next]}`) {
      history.replaceState(history.state, '', `#${HASH[next]}`)
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    }
    requestAnimationFrame(() => heading.current?.focus())
  }, [])
  // A sheet opening (from the dialog, a copy or a resumed report) always shows it; one closing on its own returns to the cards.
  const report = useCallback((sheet: CashSheet, context: string | null) => {
    const before = openRef.current[sheet]
    if (before === context) return
    openRef.current = { ...openRef.current, [sheet]: context }; setOpen(openRef.current)
    if (before === null) show(sheet)
    else if (context === null) setPane(current => current === sheet ? 'sheets' : current)
  }, [show])
  const onOpen = useMemo(() => Object.fromEntries(CASH_SHEETS.map(sheet => [sheet, (context: string | null) => report(sheet, context)])) as Record<CashSheet, (context: string | null) => void>, [report])
  const pendingImport = useRef(imports.pending); pendingImport.current = imports.pending
  useEffect(() => {
    if (!visible) return
    const fromHash = () => {
      const hash = window.location.hash.slice(1)
      const sheet = CASH_SHEETS.find(value => HASH[value] === hash)
      if (sheet && openRef.current[sheet] !== null) setPane(sheet)
      else if (hash === 'saved') setPane(current => current === 'day' ? current : 'saved')
      else if (!hash || hash === 'cash-out' || sheet) {
        setPane('sheets')
        // Report links land on that sheet's start box. A resumed report opens by itself.
        if (sheet && sheet !== 'cash-out' && pendingImport.current?.snapshot.kind !== sheet) setStarting(sheet)
      }
    }
    fromHash()
    window.addEventListener('hashchange', fromHash)
    return () => window.removeEventListener('hashchange', fromHash)
  }, [pathname, visible])
  // Saved cash and report details never outlive the manager's access.
  useEffect(() => { if (!token) { setReports([]); setDay(null); setResume(null); setPane(current => current === 'day' ? 'saved' : current) } }, [token])

  const navigate = (event: MouseEvent, next: Pane) => { event.preventDefault(); setDay(null); show(next) }
  /** Open work is dealt with before anything is typed in the box. */
  async function replace(sheet: CashSheet, done: () => void) {
    if (openRef.current[sheet] === null || sheet === 'comparison') { done(); return }
    const context = openRef.current[sheet]!
    if (sheet === 'cash-out') await transitions.changeScoped('cash', () => { done(); return true }, { key: 'sheets.already.cash-out', params: { context } })
    else if (await confirmation.ask(context ? { key: `sheets.already.${sheet}`, params: { context } } : { key: 'sheets.closeWarning' }, true)) done()
  }
  const begin = (sheet: CashSheet) => void replace(sheet, () => setStarting(sheet))
  const startSheet = (sheet: CashSheet, start: SheetStart) => {
    const run = () => { setStarts(current => ({ ...current, [sheet]: start })); if (openRef.current[sheet] !== null) show(sheet); else setStarting(null) }
    if (starting === 'choose') void replace(sheet, run)
    else run()
  }
  async function resumeDraft(source: ReadyCashDraft) {
    setDamaged(false)
    if (source.sheet === 'cash-out') { setResume(source); return }
    const { payload, context, preparer } = source.draft
    try { if (payload.output) await workbookBytes(payload.output) } catch { setDamaged(true); return }
    const dates = context.period ?? { start: context.businessDate!, end: context.businessDate! }
    void replace(source.sheet, () => startSheet(source.sheet, { nonce: crypto.randomUUID(), name: preparer, store: context.storeId, ...dates, snapshot: structuredClone(payload) }))
  }
  const close = (next: 'sheets' | 'saved' | 'draft') => {
    if (next !== 'sheets') setFilter({ ...NO_CASH_FILTER, status: next === 'draft' ? 'draft' : 'saved' })
    show(next === 'sheets' ? 'sheets' : 'saved')
  }
  const addReports = useCallback((records: ImportHistoryRecord[]) => setReports(current => [...records, ...current.filter(item => !records.some(record => record.id === item.id && record.storeId === item.storeId))]), [])
  const saved = (record: ImportHistoryRecord) => addReports([record])
  const loadCashout = useCallback(async (location: string, date: string) => {
    const store = importStore(location)
    if (!store) throw new Error(t('bookkeeping.pickStore'))
    return fetchCashoutSnapshot(store, date, token)
  }, [token, t])

  const isSheet = (value: Pane): value is CashSheet => CASH_SHEETS.some(sheet => sheet === value)
  const panel = (sheet: CashSheet) => ({ id: `panel-${sheet}`, 'data-cash-panel': sheet, hidden: pane !== sheet })
  const stillOpen = CASH_SHEETS.filter(sheet => open[sheet] !== null && pane !== sheet && (token || IMPORT_SCOPES.some(value => value === sheet)))
  const title: TranslationKey = isSheet(pane) ? `sheets.type.${pane}` : pane === 'day' ? 'sheets.day' : pane === 'saved' ? 'sheets.saved' : 'sheets.list'
  return <div className={`${styles.workspace} ${kit.workspace}`}>
    <InternalTheme><div className="print:hidden">
      <div className={styles.titleRow}><h1>{t('shell.cash')}</h1><div className={kit.titleActions}>
        {visible && stillOpen.length > 0 && <StillOpen items={stillOpen.map(sheet => ({ id: sheet, title: t(`sheets.type.${sheet}`), context: open[sheet]!, onOpen: () => show(sheet) }))}/>}
        {token && <Button data-sheet-new variant="primary" onClick={() => setStarting('choose')}>{t('sheets.new')}</Button>}</div></div>
      <nav aria-label={t('sheets.nav')} className={`${styles.views} ${kit.views}`}>{(['sheets', 'saved'] as const).map(value =>
        <a key={value} data-local-view="true" href={`#${HASH[value]}`} aria-current={pane === value ? 'page' : undefined} onClick={event => navigate(event, value)}>{t(value === 'sheets' ? 'sheets.list' : 'sheets.saved')}</a>)}</nav>
      <h2 ref={heading} tabIndex={-1} data-cash-heading className={styles.heading}>{t(title)}</h2>
      {confirmation.dialog}
      {damaged && <p role="alert" className={styles.status}>{t('sheets.damaged')}</p>}
      <section hidden={pane !== 'sheets'} data-cash-library="sheets"><SheetCards onNew={begin}/></section>
      {visible && !token && (pane === 'saved' || pane === 'day') && <CodeGate id="cash-list-code" onUnlock={unlock} title={t('sheets.saved')}/>}
      {token && <section hidden={pane !== 'saved'} data-cash-library="saved">
        <CashList token={token} shown={visible && pane === 'saved'} busy={false} filter={filter} setFilter={setFilter} reports={reports} onFound={addReports} onExpired={expire}
          onOpenDay={(store, date) => { setDay({ store, date }); setPane('day'); requestAnimationFrame(() => heading.current?.focus()) }}
          onOpenReport={record => void imports.resume(record)} onResume={source => void resumeDraft(source)} onLegacy={() => setPane('cash-out')}/>
      </section>}
      {visible && starting && <CashStart key={starting} sheet={starting === 'choose' ? null : starting} unlocked={!!token} onUnlock={unlock} onStart={startSheet}
        onClose={() => { setStarting(null); if (pane === 'sheets') show('sheets') }}/>}
      {visible && token && resume?.sheet === 'cash-out' && <ResumeCount source={resume} onClose={() => setResume(null)} onResume={name => {
        const { draft } = resume, date = draft.context.businessDate!
        setResume(null)
        void replace('cash-out', () => startSheet('cash-out', { nonce: crypto.randomUUID(), name, store: draft.context.storeId, start: date, end: date, draft }))
      }}/>}
    </div>
    {token && pane === 'day' && day && <SavedCashDay key={`${day.store}:${day.date}`} store={day.store} date={day.date} token={token} onExpired={expire} onBack={() => { setDay(null); show('saved') }}/>}
    </InternalTheme>

    {/* Sheets stay mounted so moving around never drops a half-filled one. */}
    <section {...panel('cash-out')}><WorkspaceVisibility.Provider value={visible && pane === 'cash-out'}>
      <CashOut token={token} onUnlock={unlock} onLocked={expire} start={starts['cash-out'] ?? null} onOpen={onOpen['cash-out']} onClose={close}
        onFind={(store, date) => { setFilter({ ...NO_CASH_FILTER, store, from: date, to: date }); show('saved') }}/>
    </WorkspaceVisibility.Provider></section>
    <section {...panel('sales')}><WorkspaceVisibility.Provider value={visible && pane === 'sales'}>
      <SalesConverter token={token} loadCashout={token ? loadCashout : null} start={starts.sales ?? null} onOpen={onOpen.sales} onClose={close} onSaved={saved}/>
    </WorkspaceVisibility.Provider></section>
    <section {...panel('hours')}><WorkspaceVisibility.Provider value={visible && pane === 'hours'}>
      <HoursConverter token={token} start={starts.hours ?? null} onOpen={onOpen.hours} onClose={close} onSaved={saved}/>
    </WorkspaceVisibility.Provider></section>
    <section {...panel('comparison')}><WorkspaceVisibility.Provider value={visible && pane === 'comparison'}>
      {!token && visible && pane === 'comparison' && <CodeGate id="comparison-code" onUnlock={unlock} title={t('sheets.type.comparison')}/>}
      <ScheduledActualReport token={token} start={starts.comparison ?? null} onOpen={onOpen.comparison} onClose={close}/>
    </WorkspaceVisibility.Provider></section>
  </div>
}

function SheetCards({ onNew }: { onNew: (sheet: CashSheet) => void }) {
  const { t } = useInternalLanguage(), base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
  return <><p className="mb-5">{t('sheets.help')}</p><ul className={styles.blanks}>{CASH_SHEETS.map(sheet => <li key={sheet} data-file-kind="excel">
    <div className={kit.card}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`${base}/internal/sheet-previews/${sheet}.webp`} alt="" loading="lazy"/>
      <span className={styles.blankTitle}><span>{t(`sheets.type.${sheet}`)}</span></span>
      <p className={kit.about}>{t(`sheets.about.${sheet}`)}</p>
    </div>
    <Button icon="plus" data-sheet-card={sheet} aria-label={`${t('sheets.new')} · ${t(`sheets.type.${sheet}`)}`} onClick={() => onNew(sheet)}>{t('sheets.new')}</Button>
  </li>)}</ul></>
}

function ResumeCount({ source, onClose, onResume }: { source: ReadyCashDraft; onClose: () => void; onResume: (name: string) => void }) {
  const { t } = useInternalLanguage(), [name, setName] = useState(source.draft.preparer)
  return <Modal title={t('drafts.resumeCopy')} onClose={onClose}><form onSubmit={event => { event.preventDefault(); if (name.trim()) onResume(name.trim()) }}>
    <p className="my-3">{t(`sheets.type.${source.sheet}`)} · {source.draft.context.storeId} · {source.draft.context.businessDate}</p>
    <label htmlFor="sheet-resume-name">{t('files.yourName')}</label><input id="sheet-resume-name" value={name} maxLength={120} autoComplete="name" onChange={event => setName(event.target.value)}/>
    <Button type="submit" variant="primary" className="mt-4" disabled={!name.trim()}>{t('drafts.resumeCopy')}</Button>
  </form></Modal>
}
