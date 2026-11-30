'use client'

import { useLayoutEffect, useState, type FormEvent } from 'react'
import { useInternalLanguage } from './InternalLanguage'
import { Button } from './ui/controls'
import { CodeGate, STORE_LABELS } from './CashOut'
import { Modal, STORE_KEY } from './SheetKit'
import { CASHOUT_STORES, type CashoutStore } from '@/lib/cashout-store'
import { businessDate } from '@/lib/internal-tools/contracts'
import { CASH_SHEETS, type CashSheet } from '@/lib/internal-tools/cash-sheets'
import type { CashoutDraftSheet } from '@/lib/internal-tools/cashout-draft'
import type { Draft } from '@/lib/internal-tools/drafts'
import type { ImportSnapshot } from '@/lib/converter/import-snapshot'
import styles from './forms-workspace.module.css'

/** What a sheet opens with. A new `nonce` starts it again; a draft or snapshot resumes that copy. */
export type SheetStart = { nonce: string; name: string; store: CashoutStore | 'both'; start: string; end: string; draft?: Draft<CashoutDraftSheet>; snapshot?: ImportSnapshot }
/** Sales and hours have always worked without the manager code. */
export const needsCode = (sheet: CashSheet | null) => sheet === 'cash-out' || sheet === 'comparison'
const byPeriod = (sheet: CashSheet | null) => sheet === 'hours' || sheet === 'comparison'

export default function CashStart({ sheet: preset, unlocked, onUnlock, onClose, onStart }: {
  sheet: CashSheet | null; unlocked: boolean; onUnlock: (token: string) => void; onClose: () => void; onStart: (sheet: CashSheet, start: SheetStart) => void
}) {
  const { t } = useInternalLanguage()
  const locked = !unlocked && needsCode(preset)
  return <Modal footer={locked} title={t(preset ? `sheets.type.${preset}` : 'sheets.new')} onClose={onClose}>
    {locked ? <CodeGate onUnlock={onUnlock} title={t(`sheets.type.${preset!}`)}/> : <Fields preset={preset} onClose={onClose} onStart={onStart}/>}
  </Modal>
}

function Fields({ preset, onClose, onStart }: { preset: CashSheet | null; onClose: () => void; onStart: (sheet: CashSheet, start: SheetStart) => void }) {
  const { t } = useInternalLanguage()
  const [sheet, setSheet] = useState(preset), [name, setName] = useState('')
  const [start, setStart] = useState(() => byPeriod(preset) ? '' : new Date().toLocaleDateString('en-CA')), [end, setEnd] = useState('')
  const [store, setStore] = useState<CashoutStore | 'both' | ''>(() => { try { return CASHOUT_STORES.find(value => value === localStorage.getItem(STORE_KEY)) ?? '' } catch { return '' } })
  // Focus before anyone can type: directly when the box is already open, or through autofocus as it opens.
  useLayoutEffect(() => {
    const first = preset && document.getElementById(byPeriod(preset) ? 'sheet-start' : 'sheet-name')
    if (first) { first.setAttribute('autofocus', ''); first.focus() }
  }, [preset])
  const period = byPeriod(sheet), reversed = period && !!start && !!end && start > end
  const pick = (value: CashSheet) => {
    if (byPeriod(value) !== period) { setStart(byPeriod(value) ? '' : new Date().toLocaleDateString('en-CA')); setEnd('') }
    if (value !== 'comparison' && store === 'both') setStore('')
    setSheet(value)
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    const last = period ? end : start
    if (!sheet || !businessDate(start) || !businessDate(last) || reversed || !name.trim() || !store) return
    if (store !== 'both') try { localStorage.setItem(STORE_KEY, store) } catch { /* asks again next time */ }
    onStart(sheet, { nonce: crypto.randomUUID(), name: name.trim(), store, start, end: last })
  }
  return <form onSubmit={submit} className={styles.start}>
    {!preset && <fieldset><legend>{t('sheets.kind')}</legend>{CASH_SHEETS.map(value => <label key={value} data-sheet-type={value}><input type="radio" name="sheet-type" required checked={sheet === value} onChange={() => pick(value)}/>{t(`sheets.type.${value}`)}</label>)}</fieldset>}
    <div><label htmlFor="sheet-start">{t(period ? 'imports.startDate' : 'common.date')}</label><input id="sheet-start" type="date" required value={start} onChange={event => setStart(event.target.value)}/></div>
    {period && <div><label htmlFor="sheet-end">{t('imports.endDate')}</label><input id="sheet-end" type="date" required min={start || undefined} value={end} aria-invalid={reversed || undefined} aria-describedby={reversed ? 'sheet-end-error' : undefined} onChange={event => setEnd(event.target.value)}/>
      {reversed && <p id="sheet-end-error" role="alert">{t('sheets.period')}</p>}</div>}
    <div><label htmlFor="sheet-name">{t('files.yourName')}</label><input id="sheet-name" required pattern=".*\S.*" maxLength={120} autoComplete="name" value={name} onChange={event => setName(event.target.value)}/></div>
    <div><label htmlFor="sheet-store">{t('common.store')}</label><select id="sheet-store" required value={store} onChange={event => setStore(event.target.value as typeof store)}>
      <option value="">{t('files.chooseStore')}</option>{sheet === 'comparison' && <option value="both">{t('comparison.both')}</option>}
      {CASHOUT_STORES.map(value => <option key={value} value={value}>{STORE_LABELS[value]}</option>)}</select></div>
    <div className={styles.startActions}><Button onClick={onClose}>{t('feedback.cancel')}</Button><Button type="submit" variant="primary">{t('sheets.start')}</Button></div>
  </form>
}
