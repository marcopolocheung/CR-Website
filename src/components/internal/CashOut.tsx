'use client'
import { useCashSave } from './useCashSave'
import type { SavedCashoutRecord } from '@/lib/cashout-record'
import { useCashCopyTransition } from './CashCopyTransition'
import { internalThemeClassName } from './ui/Theme'
import { Icon } from './ui/Icon'
import styles from './cash-workspace.module.css'
import { useWorkspaceVisible } from './WorkspaceVisibility'
import { useManagerSession } from './ManagerSession'
import { managerSession } from '@/lib/internal-tools/manager-session'
import { useWorkTransitions } from './NavigationProtection'

import { useShellAvailable, useShellTask } from './ShellTask'

import { useCallback, useEffect, useMemo, useRef, useState, useId } from 'react'
import type { FormEvent, SetStateAction } from 'react'
import { useInternalLanguage } from './InternalLanguage'
import { LabeledInput, EmptyState, SaveFeedback, focusField, useConfirmation } from './Feedback'
import DraftChooser, { downloadDraftSource } from './DraftChooser'
import { draftKey, newDraft, saveDraft, type Draft, type DraftContext } from '@/lib/internal-tools/drafts'
import { isCashoutDraftSheet, readUnassignedCashout, changeCount, changeAmount, stepCount, countInput, amountInput, parseCountInput, parseDenominationAmount, type CashoutDraftCashier, type CashoutDraftSheet } from '@/lib/internal-tools/cashout-draft'
import { businessDate } from '@/lib/internal-tools/contracts'
import { useNavigationProtection } from './NavigationProtection'
import EntryWorkspace from './EntryWorkspace'
import { Button, Paper } from './ui/controls'
import { PaperSheet, SheetHeading, SheetLine, SheetRow, SignedCell, StoreMark, paperDate } from './SheetKit'
import type { SheetStart } from './CashStart'
import kit from './sheet-kit.module.css'
import { readCashRecovery } from '@/lib/internal-tools/cashout-save'
import { canonicalJson } from '@/lib/internal-tools/json'
import { errorKey, type Message } from '@/lib/internal-tools/i18n'
import {
  DENOMINATIONS,
  FLOAT_CENTS,
  cashierTotals,
  dayTotals,
  formatCents,
  parseCashAmount,
  shiftTotals,
} from '@/lib/cashout'
import {
  CASHOUT_STORES,
  fetchToastCash,
  ToastFillError,
  type CashoutStore,
} from '@/lib/cashout-store'
import { applyToastFill } from '@/lib/cashout-toast'
import { StoreAuthError, verifyWriteToken } from '@/lib/schedule-store'

type Shift = 'am' | 'pm'
type Sheet = CashoutDraftSheet

export const STORE_LABELS: Record<CashoutStore, string> = { CR3: 'CR3 · W Military', CR2: 'CR2 · SW Military' }
const today = () => new Date().toLocaleDateString('en-CA')
const newCashier = (): CashoutDraftCashier => ({ name: '', counts: DENOMINATIONS.map(() => 0), countInputs: DENOMINATIONS.map(() => ''), toast: '' })
const emptySheet = (): Sheet => ({ am: [newCashier()], pm: [newCashier()], zReport: '', extraMoney: '' })

const inputClass =
  'min-h-11 w-full border border-gray-300 rounded-lg px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-red-500 print:min-h-0 print:py-2 print:text-sm'

function Money({ cents }: { cents: number }) {
  return <span data-cash-money className="font-mono font-semibold">{formatCents(cents)}</span>
}

/** Touch and mouse arrows beside a box. Keyboards use the Up and Down keys in the box itself, so Tab still moves box to box. */
function Steps({ cashier, index, field, onStep, children }: { cashier: CashoutDraftCashier; index: number; field: 'count' | 'amount'; onStep: (by: 1 | -1) => void; children: React.ReactNode }) {
  const { t } = useInternalLanguage(), amount = formatCents(DENOMINATIONS[index])
  return <div className={kit.steps} onKeyDown={event => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown' || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault(); onStep(event.key === 'ArrowUp' ? 1 : -1)
  }}>
    {children}
    {([-1, 1] as const).map(by => <button key={by} type="button" tabIndex={-1} data-step={by === 1 ? 'up' : 'down'} disabled={!stepCount(cashier, index, by, field)}
      aria-label={t(`sheets.cash.${field}${by === 1 ? 'Up' : 'Down'}`, { amount })} onClick={() => onStep(by)}><Icon name="chevron" size={18} /></button>)}
  </div>
}

/** Manager code gate. Same token as the scheduler demo; kept in memory only, never stored. */
export function CodeGate({ onUnlock, title, id = 'cashout-code' }: { onUnlock: (token: string) => void; title?: string; id?: string }) {
  const { t: tr } = useInternalLanguage()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Message | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!code || busy) return
    setBusy(true)
    setError(null)
    try {
      const generation = managerSession.getSnapshot().generation
      await verifyWriteToken(code)
      if (!managerSession.active || generation === managerSession.getSnapshot().generation) onUnlock(code)
    } catch (caught) {
      setError({ key: errorKey(caught) })
      focusField(id)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="max-w-md my-8 bg-white rounded-xl border border-gray-200 shadow-sm p-6">
      <h2 className="text-xl font-semibold text-gray-900 mb-2">{title ?? tr('cash.title')}</h2>
      <p className="text-sm text-gray-600 mb-4">{tr('cash.managerInstructions')}</p>
      <LabeledInput id={id} label={{ key: 'cash.managerCode' }} error={error}
        type="password" autoComplete="off" value={code} onChange={event => setCode(event.target.value)} className={inputClass} />
      <button
        type="submit"
        disabled={!code || busy}
        className="min-h-11 mt-4 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50"
      >
        {tr(busy ? 'cash.checking' : 'cash.unlock')}
      </button>
    </form>
  )
}

type CashOutProps = {
  token: string; onUnlock: (token: string) => void; onLocked: () => void
  start: SheetStart | null; onOpen: (context: string | null) => void; onClose: (show: 'draft' | 'saved') => void
  onFind: (store: CashoutStore, date: string) => void
}
export default function CashOut(props: CashOutProps) {
  return <CashOutWorkspace {...props} />
}

function CashOutWorkspace({ token, onUnlock, onLocked, start, onOpen, onClose, onFind }: CashOutProps) {
  const visible = useWorkspaceVisible()
  const { t } = useInternalLanguage()
  const inShell = useShellAvailable()
  const [store, setStore] = useState<CashoutStore>('CR3')
  const [date, setDate] = useState(today)
  const [preparer, setPreparer] = useState('')
  const [active, setActive] = useState<Draft<Sheet> | null>(null)
  const activeRef = useRef<Draft<Sheet> | null>(null)
  const [storageFailed, setStorageFailed] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null)
  const [moved, setMoved] = useState<Message[]>([])
  const [legacy, setLegacy] = useState<string | null>(null)
  const [legacyChanged, setLegacyChanged] = useState(false)
  const confirmation = useConfirmation()
  const context = useMemo<DraftContext | null>(() => {
    const parsed = businessDate(date)
    return parsed ? { task: 'cash-out', storeId: store, businessDate: parsed } : null
  }, [store, date])
  useEffect(() => {
    if (!token) return
    try { setLegacy(localStorage.getItem('cr-cash-out')) }
    catch { setStorageFailed(true) }
  }, [token])
  const persist = useCallback((payload: Sheet): boolean => {
    const current = activeRef.current
    if (!current) return false
    // A device clock moved back must not make the copy look older than the draft, which would refuse every save.
    const now = new Date().toISOString()
    const draft = { ...current, updatedAt: now < current.createdAt ? current.createdAt : now, payload }
    activeRef.current = draft
    setActive(draft)
    try {
      const saved = saveDraft(localStorage, draft, isCashoutDraftSheet).state === 'saved'
      setStorageFailed(!saved)
      if (saved) setLastSavedAt(draft.updatedAt)
      return saved
    } catch { setStorageFailed(true); return false }
  }, [])
  const open = (draft: Draft<Sheet>) => { if (draft.context.task !== 'cash-out' || !draft.context.businessDate) return; setStore(draft.context.storeId); setDate(draft.context.businessDate); setLastSavedAt(null); setMoved([]); activeRef.current = draft; setActive(draft); persist(draft.payload) }
  /** Moves this count to another store or day, or leaves it as a draft and starts a blank one there. */
  const changeDay = (storeId: CashoutStore, day: string, keep: boolean) => {
    const current = activeRef.current, parsed = businessDate(day)
    if (!current || !parsed || !persist(current.payload)) return
    const from = `${current.context.storeId} · ${paperDate(current.context.businessDate!)}`
    const next = newDraft({ task: 'cash-out', storeId, businessDate: parsed }, current.preparer, keep ? current.payload : emptySheet())
    if (keep) {
      try {
        // The moved copy must be on the device before the old one goes. A count that was ever sent keeps its own copy and save record.
        if (saveDraft(localStorage, next, isCashoutDraftSheet).state !== 'saved') { setStorageFailed(true); return }
        const sent = readCashRecovery(localStorage, current)
        if (sent.state === 'ready' && !sent.value.attempt && sent.value.baseline === undefined) localStorage.removeItem(draftKey(current))
      } catch { setStorageFailed(true); return }
    }
    open(next)
    const { am, pm, zReport } = next.payload
    setMoved([{ key: keep ? 'sheets.cash.moved' : 'sheets.cash.startedBlank', params: { from } },
      ...(zReport.trim() || [...am, ...pm].some(cashier => cashier.toast.trim()) ? [{ key: 'sheets.cash.checkToast' as const, params: { from } }] : [])])
  }
  const started = useRef('')
  useEffect(() => {
    const day = start && businessDate(start.start)
    if (!start || !day || start.store === 'both' || !token || started.current === start.nonce) return
    started.current = start.nonce
    open(newDraft({ task: 'cash-out', storeId: start.store, businessDate: day }, start.name, start.draft?.payload ?? emptySheet(), start.draft ? { source: start.draft } : {}))
  }, [start, token])  // eslint-disable-line react-hooks/exhaustive-deps -- each nonce opens once
  const activeId = active?.id
  useEffect(() => { const current = activeRef.current; onOpen(current ? `${current.context.storeId} · ${current.context.businessDate}` : null) }, [activeId, onOpen])
  const copyTransition = useCashCopyTransition()
  useEffect(() => {
    if (!copyTransition.pending || !token) return
    open(copyTransition.pending)
    copyTransition.consume(copyTransition.pending.id)
  }, [copyTransition.pending, copyTransition.consume, token]) // Explicitly approved copy; ordinary browsing never enters here.
  const assignLegacy = async () => {
    if (!context || legacy === null || !preparer.trim()) return
    const sourceStillCurrent = () => {
      try {
        const current = localStorage.getItem('cr-cash-out')
        if (current === legacy) return true
        setLegacy(current); setLegacyChanged(true); return false
      } catch { setStorageFailed(true); return false }
    }
    if (!sourceStillCurrent()) return
    const payload = readUnassignedCashout(legacy)
    if (!payload) return
    const approved = await confirmation.ask({ key: 'cash.legacyConfirm', params: { store: context.storeId, date: context.businessDate! } })
    if (!approved || !sourceStillCurrent()) return
    setLegacyChanged(false)
    // This points to the actual retained legacy source key, not a guessed record ID/date.
    open({ ...newDraft(context, preparer, payload), sourceId: 'cr-cash-out' })
  }
  const session = useManagerSession()
  const transitions = useWorkTransitions()
  useNavigationProtection({ scope: 'cash', dirty: false, deviceSaved: !storageFailed, checkpoint: () => !activeRef.current || persist(activeRef.current.payload), leave: () => { activeRef.current = null; setActive(null); requestAnimationFrame(() => { const gate = document.querySelector<HTMLInputElement>('[data-internal-workspace]:not([hidden]) #cashout-code'); gate?.focus() }) } })
  const leave = (lock = false, nextDate?: string): boolean => {
    const current = activeRef.current
    if (current && !persist(current.payload)) return false
    activeRef.current = null
    setActive(null)
    if (nextDate) setDate(nextDate)
    if (lock) { onLocked(); requestAnimationFrame(() => focusField('cashout-code')) }
    return true
  }
  const close = (show: 'draft' | 'saved') => void transitions.change(() => { if (leave()) onClose(show) })
  useShellTask('cash', { context: token && active && context ? `${STORE_LABELS[store]} · ${date}` : null, onLock: token ? () => { leave(true) } : undefined, lockLabel: active ? 'drafts.handoff' : 'shell.lock' })
  return <div className={`${internalThemeClassName} ${styles.workspace}`}>
    {!token && visible && <CodeGate onUnlock={onUnlock} />}
    <div hidden={!token}>
    {!active && <div data-cash-context>
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <div className="min-w-0 max-w-full"><label htmlFor="cashout-store" className="mb-1 block text-sm font-medium text-gray-700">{t('common.store')}</label>
        <select id="cashout-store" value={store} disabled={!!active} onChange={event => setStore(event.target.value as CashoutStore)} className={inputClass}>
          {CASHOUT_STORES.map(store => <option key={store} value={store}>{STORE_LABELS[store]}</option>)}
        </select>
      </div>
      <div className="min-w-0 max-w-full"><label htmlFor="cashout-date" className="mb-1 block text-sm font-medium text-gray-700">{t('common.date')}</label>
        <input id="cashout-date" type="date" value={date} disabled={!!active} onChange={event => setDate(event.target.value)} className={`${inputClass} min-w-0 max-w-full`} />
      </div>
      {!active && <div className="print:hidden">
        <LabeledInput id="draft-preparer" label={{ key: 'drafts.preparer' }} maxLength={120} value={preparer} onChange={event => setPreparer(event.target.value)} className={inputClass} aria-describedby="draft-preparer-help" />
        <p id="draft-preparer-help" className="mt-1 max-w-sm text-xs text-gray-600">{t('drafts.preparerHelp')}</p>
      </div>}
    </div>
    {legacyChanged && <p role="alert" className="my-3 text-sm text-amber-900">{t('cash.legacyChanged')}</p>}
      {!context && <EmptyState message={{ key: 'imports.pickDate' }} />}
      {context && <DraftChooser context={context} preparer={preparer} createPayload={emptySheet} validate={isCashoutDraftSheet} onOpen={open} />}
      {legacy !== null && <div className="my-4 rounded-lg border border-amber-300 bg-amber-50 p-3 print:hidden">
        <p className="text-sm text-amber-900">{t('drafts.legacy')}</p>
        {readUnassignedCashout(legacy) ? <button type="button" disabled={!context || !preparer.trim()} onClick={assignLegacy} className="my-2 min-h-11 rounded-lg border border-red-300 px-3 py-2 text-sm font-medium text-red-700 disabled:opacity-50">{t('cash.assignLegacy')}</button> : <p className="mt-2 text-sm text-red-700">{t('cash.legacyInvalid')}</p>}
        <button type="button" onClick={() => downloadDraftSource(legacy)} className="min-h-11 px-3 py-2 text-sm text-red-700 underline">{t('drafts.downloadSource')}</button>
      </div>}
    </div>}
    {storageFailed && <p role="alert" className="my-3 text-sm text-red-700">{t('drafts.storageUnavailable')}</p>}
    {active && <div className={`${kit.bar} print:hidden`} data-cash-bar>
      <div>
        <p className="font-medium">{t('drafts.active', { store: STORE_LABELS[store], date, preparer: active.preparer })}</p>
        <p className="text-sm">{storageFailed ? `✕ ${t('common.unsaved')}` : lastSavedAt ? `✓ ${t('drafts.savedAt', { time: new Date(lastSavedAt).toLocaleTimeString() })}` : t('common.unsaved')}</p>
      </div>
      <div>
        <Button onClick={() => close('draft')}>{t('drafts.change')}</Button>
        {!inShell && <Button onClick={session.lock}>{t('drafts.handoff')}</Button>}
        <Button variant="quiet" onClick={() => downloadDraftSource(JSON.stringify(activeRef.current, null, 2))}>{t('drafts.downloadCurrent')}</Button>
      </div>
    </div>}
    {active && moved.length > 0 && <div role="status" data-cash-moved className="my-3 print:hidden">{moved.map(message => <p key={message.key}>{t(message.key, message.params)}</p>)}</div>}
    {active && <CashOutSheet key={active.id} token={token} onLocked={onLocked} draft={active} persist={persist} onChangeDay={changeDay} onFind={onFind} onDone={() => close('saved')} />}
    {confirmation.dialog}
    </div>
  </div>
}

function CashOutSheet({ token, onLocked, draft, persist, onChangeDay, onFind, onDone, readOnly = false }: {
  onChangeDay?: (store: CashoutStore, date: string, keep: boolean) => void; onFind?: (store: CashoutStore, date: string) => void; token: string; onLocked: () => void; draft: Draft<Sheet>; persist: (payload: Sheet) => boolean; onDone?: () => void; readOnly?: boolean }) {
  const { t: tr } = useInternalLanguage()
  const [sheet, setSheetState] = useState<Sheet>(() => draft.payload)
  const latestSheet = useRef(sheet)
  const store = draft.context.storeId
  const date = draft.context.businessDate! // Opened only from the exact cash-out day context above.
  const save = useCashSave(draft,latestSheet,token,onLocked,readOnly)
  const { state: saveState, status, busy } = save
  const [review, setReview] = useState(false)
  // What the store and date lines show. Nothing moves until a choice is made below them.
  const [place, setPlace] = useState<{ store: CashoutStore; date: string }>({ store, date })
  const placeChanged = place.store !== store || place.date !== date
  const locked = readOnly || review
  const uniqueId = useId().replace(/:/g,'')
  const idPrefix = readOnly ? `saved-${uniqueId}-` : ''
  const [deviceSaved,setDeviceSaved] = useState(false)
  useNavigationProtection({ scope: readOnly ? undefined : 'cash', dirty: !readOnly && saveState !== 'server', deviceSaved, busy: !readOnly && busy, checkpoint: () => readOnly || persist(latestSheet.current) })
  const confirmation = useConfirmation()
  // Fill from Toast (#181) keeps its own busy flag and message so it never mixes with Step 07's save state.
  // The editor is keyed by draft, so a store/date change remounts it; `mounted` and the token guard late answers.
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const tokenRef = useRef(token); tokenRef.current = token
  const [toastBusy, setToastBusy] = useState(false)
  const [toastStatus, setToastStatus] = useState<Message | null>(null)
  const fillFromToast = async () => {
    if (readOnly || toastBusy) return
    setToastBusy(true)
    setToastStatus(null)
    const current = () => mounted.current && tokenRef.current === token
    try {
      const sheet = latestSheet.current
      const hasToastFigures = [...sheet.am, ...sheet.pm].some(c => c.toast.trim()) || sheet.zReport.trim() !== ''
      if (hasToastFigures && !await confirmation.ask({ key: 'cash.toastReplaceConfirm' }, false, { key: 'cash.toastReplace' })) return
      let fill
      try {
        fill = await fetchToastCash(store, date, token)
      } catch (caught) {
        if (caught instanceof ToastFillError) {
          if (current()) setToastStatus({ key: caught.reason === 'unconfigured' ? 'cash.toastUnconfigured' : 'cash.toastFailed' })
          return
        }
        throw caught
      }
      if (!current()) return
      if (!fill.am.length && !fill.pm.length) { setToastStatus({ key: 'cash.toastEmpty', params: { store, date } }); return }
      // Apply to the latest sheet so anything typed while Toast answered is kept.
      const result = applyToastFill(latestSheet.current, fill, newCashier)
      setSheet(result.sheet)
      setToastStatus({ key: 'cash.toastFilled', params: { filled: result.filled, added: result.added } })
    } catch (caught) {
      if (!current()) return
      if (caught instanceof StoreAuthError) onLocked()
      else setToastStatus({ key: errorKey(caught) })
    } finally {
      if (mounted.current) setToastBusy(false)
    }
  }

  /** Opens the read-only sheet, or goes to the first amount that can't be saved. */
  const startReview = () => {
    if (placeChanged) { focusField(businessDate(place.date) ? 'cash-move' : 'cash-date'); return }
    const sheet = latestSheet.current
    const invalid = (['am', 'pm'] as const).flatMap(shift => sheet[shift].flatMap((cashier, index) =>
      DENOMINATIONS.flatMap((d, denomination) => parseCountInput(countInput(cashier, denomination)) === null ? [`${shift}-${index}-${d}`]
        : parseDenominationAmount(amountInput(cashier, denomination), d) === null ? [`${shift}-${index}-${d}-amount`] : [])))
    if (invalid.length) { requestAnimationFrame(() => focusField(invalid[0])); return }
    if (parseCashAmount(sheet.extraMoney ?? '') === null) { focusField('extra-money'); return }
    setReview(true)
  }

  const saveOnDevice = useCallback((payload: Sheet) => {
    const saved = persist(payload)
    setDeviceSaved(saved)
    save.edited(saved)
  }, [persist,save.edited])
  const setSheet = useCallback((update: SetStateAction<Sheet>) => {
    if (readOnly) return
    const next = typeof update === 'function' ? update(latestSheet.current) : update
    latestSheet.current = next
    setSheetState(next)
    // Update the working copy before a context/handoff action can unmount this editor.
    saveOnDevice(next)
  }, [saveOnDevice,readOnly])
  useEffect(() => { if (!readOnly) saveOnDevice(latestSheet.current) }, [saveOnDevice,readOnly])

  const updateCashier = (shift: Shift, idx: number, patch: Partial<CashoutDraftCashier>) =>
    setSheet(s => ({ ...s, [shift]: s[shift].map((c, i) => (i === idx ? { ...c, ...patch } : c)) }))

  const setCount = (shift: Shift, idx: number, d: number, value: string) => {
    setSheet(s => ({ ...s, [shift]: s[shift].map((cashier, index) => index === idx ? changeCount(cashier, d, value) : cashier) }))
  }
  const setAmount = (shift: Shift, idx: number, d: number, value: string) => {
    setSheet(s => ({ ...s, [shift]: s[shift].map((cashier, index) => index === idx ? changeAmount(cashier, d, value) : cashier) }))
  }

  const step = (shift: Shift, idx: number, d: number, by: 1 | -1, field: 'count' | 'amount') => {
    setSheet(s => ({ ...s, [shift]: s[shift].map((cashier, index) => index === idx ? stepCount(cashier, d, by, field) ?? cashier : cashier) }))
  }

  const removeCashier = async (shift: Shift, idx: number) => {
    if (await confirmation.ask({ key: 'cash.removeConfirm' }, true)) {
      setSheet(s => ({ ...s, [shift]: s[shift].filter((_, i) => i !== idx) }))
      requestAnimationFrame(() => focusField(`${shift}-add-cashier`))
    }
  }

  const day = dayTotals(sheet.am, sheet.pm, sheet.zReport, sheet.extraMoney)
  const invalidExtraMoney = parseCashAmount(sheet.extraMoney ?? '') === null
  const invalidCounts = (['am','pm'] as const).some(shift => sheet[shift].some(c => DENOMINATIONS.some((d, i) => parseCountInput(countInput(c, i)) === null || parseDenominationAmount(amountInput(c, i), d) === null)))

  useEffect(() => { if (!readOnly) document.querySelector<HTMLInputElement>('#cashout-editor input[data-entry-field]')?.focus() }, [readOnly])

  const turnIn = tr('cash.turnIn', { amount: formatCents(FLOAT_CENTS) })
  return (
    <div id={readOnly ? `${idPrefix}sheet` : 'cashout-editor'} data-cash-readonly={readOnly || undefined} data-cash-review={review || undefined}>
      {!readOnly && <SheetHeading step={review ? 'review' : 'fill'}>
        {!review && <Button icon="cash" data-toast-fill onClick={() => void fillFromToast()} disabled={busy || toastBusy || placeChanged}>{tr(toastBusy ? 'cash.toastFilling' : 'cash.toastFill')}</Button>}
        <Button icon="print" disabled={placeChanged} onClick={() => window.print()}>{tr('common.print')}</Button>
        {!review && <details className={styles.tools} data-cash-tools><summary>{tr('sheets.more')}</summary><div className={styles.toolActions}>
          <a href={`${(process.env.NEXT_PUBLIC_BASE_PATH ?? '').replace(/\/$/, '')}/internal/cash-history?store=${store}&date=${date}`}>{tr('cash.load')}</a>
          <button type="button" onClick={async () => { if (await confirmation.ask({ key: 'cash.clearConfirm' }, true)) { setSheet(emptySheet()) } }}><Icon name="close" />{tr('cash.clear')}</button>
        </div></details>}
      </SheetHeading>}
      {!readOnly && toastStatus && <p role="status" data-toast-status className="print:hidden">{tr(toastStatus.key, toastStatus.params)}</p>}
      {!readOnly && !review && <div className="mb-4"><SaveFeedback appearance="paper" state={saveState} message={status} /></div>}
      {invalidCounts && <p role="alert" className="mb-4 text-sm font-medium text-red-700"><Icon name="warning" />{tr('cash.fixCounts')}</p>}
      <EntryWorkspace appearance="paper" helpMode="details" finishId="cashout-review" summary={!locked && <>
        <div className={kit.runningTotal} data-day-summary>
          <span>{tr('cash.dayDeposit')} <strong><Money cents={day.deposit} /></strong></span>
        </div>
      </>}>
      {!locked && <p id="cash-count-help" className="my-3 print:hidden">{tr('cash.focus.alternatives')}</p>}
      <Paper emphasis={readOnly ? 'supporting' : 'active'}><PaperSheet title={tr('sheets.cash.title')}>
        <div className={kit.visit}>
          {locked ? <SheetRow><SheetLine label={tr('sheets.paper.store')}><StoreMark store={store} /></SheetLine><SheetLine label={tr('sheets.paper.date')}>{paperDate(date)}</SheetLine></SheetRow>
            : <SheetRow>
              <SheetLine label={tr('sheets.paper.store')} id="cash-store"><select id="cash-store" disabled={busy || toastBusy} value={place.store} onChange={event => setPlace({ ...place, store: event.target.value as CashoutStore })}>
                {CASHOUT_STORES.map(value => <option key={value} value={value}>{STORE_LABELS[value]}</option>)}</select></SheetLine>
              <SheetLine label={tr('sheets.paper.date')} id="cash-date"><input id="cash-date" type="date" disabled={busy || toastBusy} aria-invalid={!businessDate(place.date) || undefined} aria-describedby={placeChanged ? 'cash-move-note' : undefined}
                value={place.date} onChange={event => setPlace({ ...place, date: event.target.value })}/></SheetLine>
            </SheetRow>}
          {!locked && placeChanged && <MoveChoice from={`${store} · ${paperDate(date)}`} to={businessDate(place.date) ? `${place.store} · ${paperDate(place.date)}` : null}
            blank={canonicalJson(sheet) === canonicalJson(emptySheet())} disabled={busy || toastBusy} onCancel={() => setPlace({ store, date })}
            onMove={keep => onChangeDay?.(place.store, place.date, keep)} onFind={() => { setPlace({ store, date }); onFind?.(place.store, place.date) }}/>}
          {draft.preparer && <SheetRow><SheetLine label={tr('sheets.paper.name')}>{draft.preparer}</SheetLine></SheetRow>}
        </div>
        <div className={kit.shifts}>{(['am', 'pm'] as const).map(shift => {
          const totals = shiftTotals(sheet[shift]), name = shift.toUpperCase()
          return <section key={shift} className={kit.shift} data-shift={shift}>
            <h4>{tr('cash.shift', { shift: name })}</h4>
            {sheet[shift].map((c, idx) => {
              const t = cashierTotals(c), id = `${idPrefix}${shift}-${idx}`, shown = c.name || tr('cash.cashierPlaceholder', { number: idx + 1 })
              return <div key={idx} id={`cash-drawer-${id}`} data-cashier-card={id} role="group" aria-label={tr('cash.countContext', { shift: name, name: shown })} className={kit.drawer}>
                <div className={kit.drawerName}>
                  <SheetLine label={tr('sheets.cash.cashier')} id={locked ? undefined : `${id}-name`}>
                    {locked ? shown : <><input data-entry-field id={`${id}-name`} aria-label={tr('cash.cashierName')} placeholder={tr('cash.cashierPlaceholder', { number: idx + 1 })} value={c.name} onChange={e => updateCashier(shift, idx, { name: e.target.value })} /><span aria-hidden="true" className={kit.printName}>{shown}</span></>}
                  </SheetLine>
                  {!locked && <button type="button" onClick={() => removeCashier(shift, idx)} aria-label={tr('cash.removeCashier')} className="min-h-11 min-w-11 print:hidden"><Icon name="close" /></button>}
                </div>
                {(!c.countInputs || c.countInputs.some(value => value === null)) && <p className="mb-2 text-xs text-amber-900 print:hidden">{tr(readOnly ? 'cash.lookup.unknownCounts' : 'cash.legacyCountState')}</p>}
                <div className={kit.counts}><table className={`${kit.ruled} ${kit.drawerTable} ${locked ? '' : kit.entryTable}`}>
                  <thead><tr><th scope="col">{tr('sheets.cash.item')}</th><th scope="col" className={kit.number}>{tr('cash.count')}</th><th scope="col" className={kit.number}>{tr('cash.amount')}</th></tr></thead>
                  <tbody>{DENOMINATIONS.map((d, di) => {
                    const value = countInput(c, di), amount = amountInput(c, di)
                    const invalid = parseCountInput(value) === null, invalidAmount = parseDenominationAmount(amount, d) === null
                    if (locked) return <tr key={d}><th scope="row">{formatCents(d)}</th><td id={`${id}-${d}`} className={kit.number}>{value || '—'}</td><td id={`${id}-${d}-amount`} className={kit.number}>{amount || '—'}</td></tr>
                    const shared = { 'data-entry-field': true, type: 'text', enterKeyHint: 'next', autoComplete: 'off', spellCheck: false } as const
                    return <tr key={d}>
                      <th scope="row"><label htmlFor={`${id}-${d}`}>{formatCents(d)}</label></th>
                      <td className={kit.entry}>
                        <Steps cashier={c} index={di} field="count" onStep={by => step(shift, idx, di, by, 'count')}>
                          <input {...shared} data-count-input id={`${id}-${d}`} aria-label={tr('cash.countFor', { amount: formatCents(d) })} inputMode="numeric"
                            aria-invalid={invalid || undefined} aria-describedby={`cash-count-help${invalid ? ` ${id}-${d}-error` : ''}`} value={value}
                            onChange={e => setCount(shift, idx, di, e.target.value)} />
                        </Steps>
                        {invalid && <p id={`${id}-${d}-error`}><Icon name="warning" />{tr('cash.invalidCount')}</p>}
                      </td>
                      <td className={kit.entry}>
                        <Steps cashier={c} index={di} field="amount" onStep={by => step(shift, idx, di, by, 'amount')}>
                          <input {...shared} id={`${id}-${d}-amount`} aria-label={tr('cash.amountFor', { amount: formatCents(d) })} inputMode="decimal"
                            aria-invalid={invalidAmount || undefined} aria-describedby={`cash-count-help${invalidAmount ? ` ${id}-${d}-amount-error` : ''}`} value={amount}
                            onChange={e => setAmount(shift, idx, di, e.target.value)} />
                        </Steps>
                        {invalidAmount && <p id={`${id}-${d}-amount-error`}><Icon name="warning" />{tr('cash.invalidAmount', { amount: formatCents(d) })}</p>}
                      </td>
                    </tr>
                  })}</tbody>
                  <tbody data-drawer-totals>
                    <tr className={kit.strong}><th scope="row" colSpan={2}>{tr('cash.drawer')}</th><td className={kit.number}><Money cents={t.drawer} /></td></tr>
                    <tr><th scope="row" colSpan={2}>{turnIn}</th><td className={kit.number}><Money cents={t.turnIn} /></td></tr>
                    <tr><th scope="row" colSpan={2}>{locked ? tr('cash.toast') : <label htmlFor={`${id}-toast`}>{tr('cash.toast')}</label>}</th>
                      {locked ? <td id={`${id}-toast`} className={kit.number}>{c.toast || '—'}</td>
                        : <td className={kit.entry}><input data-entry-field id={`${id}-toast`} type="number" inputMode="decimal" step="0.01" value={c.toast} onChange={e => updateCashier(shift, idx, { toast: e.target.value })} /></td>}</tr>
                    <tr><th scope="row" colSpan={2}>{tr('cash.overShort')}</th><SignedCell cents={t.overShort} /></tr>
                  </tbody>
                </table></div>
              </div>
            })}
            <p className="mt-3 flex justify-between gap-3 font-bold"><span>{tr('cash.shiftDeposit', { shift: name })}</span><Money cents={totals.deposit} /></p>
            {!locked && <Button icon="plus" id={`${shift}-add-cashier`} className="mt-3 print:hidden" aria-label={tr('cash.focus.addDrawer', { shift: name })}
              onClick={() => { const index = sheet[shift].length; setSheet(s => ({ ...s, [shift]: [...s[shift], newCashier()] })); requestAnimationFrame(() => focusField(`${shift}-${index}-name`)) }}>{tr('cash.focus.addDrawer', { shift: name })}</Button>}
          </section>
        })}</div>
        <section className={kit.difference} data-cash-day-fields>
          <h4>{tr('sheets.cash.difference')}</h4>
          <table className={kit.ruled}><tbody>
            <tr><th scope="row">{tr('sheets.cash.over', { shift: 'AM' })}</th><SignedCell cents={day.amOverShort} /></tr>
            <tr><th scope="row">{tr('sheets.cash.over', { shift: 'PM' })}</th><SignedCell cents={day.pmOverShort} /></tr>
            <tr className={kit.strong}><th scope="row">{tr('sheets.cash.totalOver')}</th><SignedCell cents={day.overShort} /></tr>
            <tr><th scope="row">{locked ? tr('cash.extraMoney') : <label htmlFor={`${idPrefix}extra-money`}>{tr('cash.extraMoney')}</label>}</th>
              {locked ? <td className={kit.number}>{sheet.extraMoney || '—'}</td> : <td className={kit.entry}>
                <input data-entry-field id={`${idPrefix}extra-money`} type="text" inputMode="decimal" autoComplete="off" value={sheet.extraMoney ?? ''}
                  aria-invalid={invalidExtraMoney || undefined} aria-describedby={`${idPrefix}extra-money-help${invalidExtraMoney ? ` ${idPrefix}extra-money-error` : ''}`}
                  onChange={e => setSheet(s => ({ ...s, extraMoney: e.target.value }))} />
                {invalidExtraMoney && <p id={`${idPrefix}extra-money-error`} role="alert">{tr('cash.invalidExtraMoney')}</p>}
              </td>}</tr>
            <tr className={kit.strong}><th scope="row">{tr('sheets.cash.actual')}</th><td className={kit.number}><Money cents={day.deposit} /></td></tr>
            <tr><th scope="row">{locked ? tr('sheets.cash.expected') : <label htmlFor={`${idPrefix}z-report`}>{tr('sheets.cash.expected')}</label>}</th>
              {locked ? <td className={kit.number}>{sheet.zReport || '—'}</td> : <td className={kit.entry}>
                <input data-entry-field id={`${idPrefix}z-report`} type="number" inputMode="decimal" step="0.01" value={sheet.zReport} onChange={e => setSheet(s => ({ ...s, zReport: e.target.value }))} /></td>}</tr>
            <tr className={kit.strong}><th scope="row">{tr('sheets.cash.gap')}</th><SignedCell cents={day.zOverShort} /></tr>
          </tbody></table>
          {!locked && <p id={`${idPrefix}extra-money-help`} className="mt-2 text-sm print:hidden">{tr('cash.extraMoneyHelp')}</p>}
        </section>
      </PaperSheet></Paper>
      </EntryWorkspace>

      {confirmation.dialog}
      {!readOnly && <>
        {review && <div className="mt-4 print:hidden"><p className="mb-3">{tr('cash.lookup.concurrent')}</p>
          <SaveFeedback appearance="paper" state={saveState} message={busy && saveState !== 'sending' ? { key: 'common.loading' } : status} /></div>}
        <div className="my-5 flex flex-wrap gap-3 print:hidden">
          {review ? <>
            <Button disabled={busy} onClick={() => setReview(false)}>{tr('sheets.edit')}</Button>
            <Button id="cashout-save" variant={saveState === 'server' ? undefined : 'primary'} icon="check" onClick={() => void save.save()} disabled={busy || !date}>{tr('cash.save')}</Button>
            {saveState === 'server' && <Button variant="primary" data-sheet-done disabled={busy} onClick={onDone}>{tr('sheets.seeSaved')}</Button>}
          </> : <Button id="cashout-review" variant="primary" disabled={busy} onClick={startReview}>{tr('sheets.review')}</Button>}
        </div>
        {save.dialog}
        {save.recoveryIssue && <div role="alert" className="my-4 print:hidden"><p>{tr('cash.lookup.recoveryBlocked')}</p>
          {save.recoveryRaw !== null && <button type="button" className="min-h-11 underline" onClick={() => downloadDraftSource(save.recoveryRaw!)}>{tr('drafts.downloadSource')}</button>}
        </div>}
        {save.comparison && <section className="my-6 print:hidden" data-cash-comparison>
          <h2>{tr('cash.lookup.comparison')}</h2>
          <button type="button" className={styles.save} disabled={busy} onClick={() => void save.save(true)}>{tr('cash.lookup.reviewReplacement')}</button>
          <p>{tr('cash.lookup.retainedDraft')}</p>
          <details><summary>{tr('cash.lookup.frozen')}</summary><SavedCashDetail sheet={save.comparison.attempt} store={store} date={date} /></details>
          <SavedCashDetail record={save.comparison.saved} />
        </section>}
      </>}
    </div>
  )
}

/** Step 06 content and arithmetic, with every drawer visible and no editing/persistence. */
export function SavedCashDetail({ record, sheet = record?.sheet, store = record?.store, date = record?.date }: { record?: SavedCashoutRecord; sheet?: Sheet; store?: CashoutStore; date?: string }) {
  const { t } = useInternalLanguage()
  if (!sheet || !store || !date) return null
  const draft: Draft<Sheet> = { schemaVersion: 1, id: 'readonly', sourceId: null, preparer: '', createdAt: '', updatedAt: '', knownServerRevision: null,
    context: { task: 'cash-out', storeId: store, businessDate: businessDate(date)! }, payload: sheet }
  return <section className={`${internalThemeClassName} ${styles.workspace}`} data-saved-cash-detail>
    <h2>{store} · {date}</h2>
    {record && <p className="print:hidden">{t('cash.lookup.readOnly')}</p>}
    {record && <p className="mb-4">{t('cash.lookup.savedAt', { time: new Date(record.updatedAt).toLocaleString() })}</p>}
    <CashOutSheet key={record?.fingerprint ?? JSON.stringify(sheet)} token="" onLocked={() => {}} draft={draft} persist={() => true} readOnly />
    {record && <p>{t('cash.lookup.storedTotals', { deposit: formatCents(record.totals.deposit), difference: record.totals.overShort === null ? '—' : formatCents(record.totals.overShort), z: record.totals.zOverShort === null ? '—' : formatCents(record.totals.zOverShort) })}</p>}
  </section>
}

/** Shown once the store or date lines differ from the count's own, so a half-typed date never moves anything. */
function MoveChoice({ from, to, blank, disabled, onMove, onFind, onCancel }: {
  from: string; to: string | null; blank: boolean; disabled: boolean; onMove: (keep: boolean) => void; onFind: () => void; onCancel: () => void
}) {
  const { t } = useInternalLanguage()
  return <div data-cash-move className={`${kit.move} print:hidden`}>
    <p id="cash-move-note" role="status"><strong>{t('sheets.cash.notMoved', { from })}</strong> {t(to ? 'sheets.cash.moveHelp' : 'imports.pickDate', { from, to: to ?? '' })}</p>
    <div>
      {to && <><Button id="cash-move" variant="primary" disabled={disabled} onClick={() => onMove(true)}>{t(blank ? 'sheets.cash.change' : 'sheets.cash.move', { to })}</Button>
        {!blank && <Button data-move="blank" disabled={disabled} onClick={() => onMove(false)}>{t('sheets.cash.blank', { to })}</Button>}
        <Button data-move="find" onClick={onFind}>{t('sheets.cash.find')}</Button></>}
      <Button data-move="cancel" variant="quiet" onClick={onCancel}>{t('sheets.cash.stay', { from })}</Button>
    </div>
  </div>
}
