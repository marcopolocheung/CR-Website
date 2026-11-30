'use client'

import { useImportResume } from './ImportResumeTransition'
import { checkpointImport } from '@/lib/converter/import-checkpoint'
import { useShellTask } from './ShellTask'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigationProtection } from './NavigationProtection'
import { useInternalLanguage } from './InternalLanguage'
import { ErrorSummary, focusField, useConfirmation, type FieldIssue } from './Feedback'
import { errorKey, type Message, type TranslationKey } from '@/lib/internal-tools/i18n'
import { readSalesFile, sourceNumber, SourceValidationError } from '@/lib/converter/validation'
import SourceFileInput, { UNCHECKED, type FileValidation } from './SourceFileInput'
import { reviewSales, updateSalesCash, type SalesReview as Review } from '@/lib/converter/sales-review'
import SalesReview from './SalesReview'
import { generateSalesOutput } from '@/lib/converter/fillTemplate'
import { downloadWorkbookOutput, type WorkbookOutput } from '@/lib/converter/workbook-output'
import { businessDate } from '@/lib/internal-tools/contracts'
import { importStore, type ImportSnapshot } from '@/lib/converter/import-snapshot'
import ImportHistory from './ImportHistory'
import ImportRecovery from './ImportRecovery'
import { InternalTheme } from './ui/Theme'
import { Paper, Button } from './ui/controls'
import { PaperSheet, SheetHeading, SheetLine, SheetRow, signClass } from './SheetKit'
import type { SheetStart } from './CashStart'
import type { ImportHistoryRecord } from '@/lib/converter/import-api'
import kit from './sheet-kit.module.css'
import SalesPage from './SalesPage'
import { StoreMark } from './SheetKit'
import styles from './sales-stages.module.css'
import type { DraftContext } from '@/lib/internal-tools/drafts'
import type { fetchCashoutSnapshot } from '@/lib/cashout-store'

type FileKey = 'general' | 'lunch' | 'dinner'
type FileMap = Record<FileKey, File | null>

export const LOCATIONS = ['CHINA ROSE #3 - 7046 W MILITARY DR', 'CHINA ROSE #2 - 2535 SW MILITARY DR']
import { weekday, salesContext, consistentSalesContext, needsContextReview, type CashoutLink } from '@/lib/converter/sales-context'
const EMPTY_FORM = {
  firstName: '', lastName: '', day: '', date: '', location: '',
  amDeposit: '', pmDeposit: '', amOverShort: '', pmOverShort: '',
}

const CASH_FIELDS = ['amDeposit', 'pmDeposit', 'amOverShort', 'pmOverShort'] as const
const dollars = (cents: number | null) => (cents === null ? '' : (cents / 100).toFixed(2))

/**
 * Toast Excel → bookkeeping Excel. Ported from the excel-converter repo; same
 * fields, same cells, same filename. `loadCashout` fills the AM/PM deposit and
 * over/short fields from a saved cash-out day when the manager is unlocked.
 */
export default function SalesConverter({
  loadCashout, token = '', start, onOpen, onClose, onSaved,
}: { token?: string; start: SheetStart | null; onOpen: (context: string | null) => void; onClose: (show: 'sheets' | 'saved') => void; onSaved: (record: ImportHistoryRecord) => void
  loadCashout: ((location: string, date: string) => ReturnType<typeof fetchCashoutSnapshot>) | null
}) {
  const { t: tr } = useInternalLanguage()
  const [stage, setStage] = useState<'files' | 'review' | 'report'>('files')
  const [open, setOpen] = useState(false), [savedOutput, setSavedOutput] = useState<WorkbookOutput | null>(null)
  const parsed = useRef<Partial<Record<FileKey, NonNullable<Awaited<ReturnType<typeof readSalesFile>>['value']>>>>({})
  const [cashoutLink, setCashoutLink] = useState<CashoutLink | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [files, setFiles] = useState<FileMap>({ general: null, lunch: null, dinner: null })
  const [validation, setValidation] = useState<Record<FileKey, FileValidation>>({ general: UNCHECKED, lunch: UNCHECKED, dinner: UNCHECKED })
  const generation = useRef({ general: 0, lunch: 0, dinner: 0 })
  const converting = useRef(false)
  const [busy, setBusy] = useState(false)
  const [review, setReview] = useState<Review | null>(null)
  const [acknowledged, setAcknowledged] = useState(false)
  const [output, setOutput] = useState<WorkbookOutput | null>(null)
  const [deviceSaved, setDeviceSaved] = useState(false)
  const [fileReset, setFileReset] = useState(0)
  const [resumed, setResumed] = useState(false)
  const confirmation = useConfirmation()
  const editVersion = useRef(0)
  const cashoutRequest = useRef(0)
  // Amounts still exactly as a cash count filled them, and whether to fill them again for a new day.
  const filled = useRef<Partial<typeof EMPTY_FORM>>({})
  const [refill, setRefill] = useState(false)
  const [status, setStatus] = useState<Message | null>(null)
  const [issues, setIssues] = useState<FieldIssue[]>([])
  useNavigationProtection({ scope: 'sales-import', busy, checkpoint: () => {
    const dirty = Object.values(form).some(Boolean) || Object.values(files).some(Boolean) || !!review
    if (!dirty) return true
    try { return checkpointImport(localStorage, snapshot, `${form.firstName} ${form.lastName}`.trim()) } catch { return false }
  }, dirty: Object.values(form).some(Boolean) || Object.values(files).some(Boolean), deviceSaved })

  const opened = [importStore(form.location), form.date].filter(Boolean).join(' · ')
  useEffect(() => { onOpen(open ? opened : null) }, [open, opened, onOpen])
  useShellTask('sales', { context: [importStore(form.location), form.date].filter(Boolean).join(' · ') })

  function invalidateReview() { editVersion.current++; setReview(null); setOutput(null); setDeviceSaved(false); setAcknowledged(false); setStatus(null) }
  function withoutOtherDay(next: typeof EMPTY_FORM) {
    const stale = CASH_FIELDS.filter(name => next[name] && filled.current[name] === next[name])
    if (!stale.length) return next
    // An amount changed by hand stays, so nothing is filled over it.
    setRefill(CASH_FIELDS.every(name => filled.current[name] !== undefined && next[name] === filled.current[name]))
    filled.current = {}
    return { ...next, ...Object.fromEntries(stale.map(name => [name, ''])) }
  }
  const handleInput = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const name = e.target.name
    if (CASH_FIELDS.some(field => field === name)) {
      setRefill(false)
      const next = { ...form, [name]: e.target.value }
      editVersion.current++; setOutput(null); setDeviceSaved(false); setAcknowledged(false); setStatus(null); setCashoutLink(null)
      setForm(next); setReview(current => current ? { ...updateSalesCash(current, next), context: current.context ? { ...current.context, cashout: null } : undefined } : null)
      return
    }
    const typed = { ...form, [name]: e.target.value, ...(name === 'date' ? { day: weekday(e.target.value) } : {}) }
    const next = ['date', 'location'].includes(name) ? withoutOtherDay(typed) : typed
    const cleared: Message | null = next === typed ? null : { key: 'sheets.sales.cashCleared' }
    if (resumed && review) {
      editVersion.current++; setOutput(null); setDeviceSaved(false); setAcknowledged(false); setStatus(cleared); setCashoutLink(null); setIssues([])
      setForm(next); setReview({ ...updateSalesCash(review, next), context: review.context ? { ...review.context, cashout: null, reason: ['date','location'].includes(name) ? '' : review.context.reason } : undefined })
      return
    }
    invalidateReview()
    setStage('files')
    setCashoutLink(null)
    setStatus(cleared)
    setForm(next)
  }

  async function fillFromCashout() {
    if (!loadCashout) return
    const missing: FieldIssue[] = []
    if (!form.location) missing.push({ fieldId: 'sc-location', message: { key: 'imports.pickLocation' } })
    if (!form.date) missing.push({ fieldId: 'sc-date', message: { key: 'imports.pickDate' } })
    setIssues(missing)
    if (missing.length) { setStatus(null); focusField(missing[0].fieldId); return }
    const version = editVersion.current
    const request = ++cashoutRequest.current
    setStatus({ key: 'imports.loadingCashout' })
    try {
      const saved = await loadCashout(form.location, form.date)
      if (editVersion.current !== version || cashoutRequest.current !== request) return
      if (!saved) { setCashoutLink(null); return setStatus({ key: 'imports.noCashout', params: { date: form.date } }) }
      editVersion.current++; setOutput(null); setAcknowledged(false); setDeviceSaved(false)
      const totals = saved.totals
      setCashoutLink(saved.link)
      const next = filled.current = {
        ...form,
        amDeposit: dollars(totals.amDeposit),
        pmDeposit: dollars(totals.pmDeposit),
        amOverShort: dollars(totals.amOverShort),
        pmOverShort: dollars(totals.pmOverShort),
      }
      setForm(next); setReview(current => current ? { ...updateSalesCash(current, next), context: current.context ? { ...current.context, cashout: saved.link } : undefined } : null)
      setStatus({ key: 'imports.filledCashout', params: { date: form.date } })
    } catch (err) {
      if (editVersion.current === version && cashoutRequest.current === request) setStatus({ key: errorKey(err) })
    }
  }

  // Waits for the date to be finished, then fills from that day's cash count.
  const fill = useRef(fillFromCashout); fill.current = fillFromCashout
  useEffect(() => {
    if (!refill || busy || !loadCashout || !businessDate(form.date) || !form.location) return
    const timer = setTimeout(() => { setRefill(false); void fill.current() }, 700)
    return () => clearTimeout(timer)
  }, [refill, busy, loadCashout, form.date, form.location])

  async function selectFile(key: FileKey, file: File) {
    invalidateReview()
    setResumed(false); setStage('files'); delete parsed.current[key]
    const version = ++generation.current[key]
    setFiles(current => ({ ...current, [key]: file }))
    setStatus(null)
    setValidation(current => ({ ...current, [key]: { ...UNCHECKED, checking: true } }))
    const result = await readSalesFile(file, key)
    if (generation.current[key] !== version) return
    setValidation(current => ({ ...current, [key]: { checking: false, valid: !!result.value, issues: result.issues } }))
    if (result.value) parsed.current[key] = result.value
    if (parsed.current.general && parsed.current.lunch && parsed.current.dinner) {
      const metadata = consistentSalesContext(salesContext(Object.fromEntries((['general','lunch','dinner'] as const).map(slot => [slot, { name: '', workbook: parsed.current[slot]! }])) as Parameters<typeof salesContext>[0]))
      if (metadata) setForm(current => ({ ...current, date: current.date || metadata.date, day: weekday(current.date || metadata.date), location: current.location || LOCATIONS.find(location => importStore(location) === metadata.store) || '' }))
    }
  }

  async function handlePrepare() {
    if (converting.current || !files.general || !files.lunch || !files.dinner) return
    const invalid: FieldIssue[] = []
    if (!form.location) invalid.push({ fieldId: 'sc-location', message: { key: 'imports.pickLocation' } })
    if (!form.date) invalid.push({ fieldId: 'sc-date', message: { key: 'imports.pickDate' } })
    setIssues(invalid)
    if (invalid.length) { setStatus(null); focusField(invalid[0].fieldId); return }
    invalidateReview()
    converting.current = true
    setBusy(true)
    setStatus({ key: 'imports.parsing' })
    try {
      const keys = ['general', 'lunch', 'dinner'] as const
      const results = await Promise.all(keys.map(key => readSalesFile(files[key]!, key)))
      setValidation(Object.fromEntries(keys.map((key, i) => [key, { checking: false, valid: !!results[i].value, issues: results[i].issues }])) as Record<FileKey, FileValidation>)
      const firstBad = results.findIndex(result => !result.value)
      if (firstBad !== -1) { setStatus({ key: 'importValidation.blocked' }); focusField(`sc-file-${keys[firstBad]}`); return }
      const sources = {
        general: { name: files.general.name, workbook: results[0].value! },
        lunch: { name: files.lunch.name, workbook: results[1].value! },
        dinner: { name: files.dinner.name, workbook: results[2].value! },
      }
      const safeForm = { ...form, day: weekday(form.date) }
      for (const name of ['amDeposit','pmDeposit','amOverShort','pmOverShort'] as const) if (safeForm[name].trim() && sourceNumber(safeForm[name]) === null) safeForm[name] = ''
      const prepared = updateSalesCash(reviewSales(sources, safeForm), { ...form, day: weekday(form.date) })
      prepared.sources = prepared.sources.map((source, index) => ({ ...source, fingerprint: results[index].fingerprint }))
      setReview({ ...prepared, context: salesContext(sources, cashoutLink) })
      setStatus(null); setStage('review')
    } catch (err) {
      setStatus({ key: err instanceof SourceValidationError ? 'importValidation.blocked' : 'importValidation.exportFailed' })
    } finally { converting.current = false; setBusy(false) }
  }

  async function handleConvert(download = false) {
    if (converting.current || !businessDate(form.date) || !importStore(form.location) || cashIssues.length || !review || !acknowledged || (needsContextReview(review.context, review.form.date, importStore(review.form.location)) && !review.context?.reason.trim())) return
    editVersion.current++ // Ignore an earlier cash-out fill arriving during this snapshot’s export.
    converting.current = true
    setBusy(true)
    setStatus({ key: 'imports.parsing' })
    try {
      const generated = output ?? await generateSalesOutput(review.metrics, review.form)
      if (!output) { setOutput(generated); setDeviceSaved(false) }
      setStage('report')
      if (download) { await downloadWorkbookOutput(generated); setStatus({ key: 'salesStages.downloadStarted' }) }
      else setStatus({ key: 'sheets.readyHelp' })
    } catch { setStatus({ key: 'importValidation.exportFailed' }) }
    finally { converting.current = false; setBusy(false) }
  }

  const context = useMemo<DraftContext | null>(() => {
    const storeId = importStore(form.location), date = businessDate(form.date)
    return storeId && date ? { task: 'sales-import', storeId, businessDate: date } : null
  }, [form.location, form.date])
  const snapshot = useMemo<ImportSnapshot | null>(() => review && !(['amDeposit','pmDeposit','amOverShort','pmOverShort'] as const).some(name => form[name].trim() && sourceNumber(form[name]) === null) ? { version: 1, kind: 'sales', review, output } : null, [review, output, form])
  function restoreSnapshot(snapshot: ImportSnapshot) {
    if (snapshot.kind !== 'sales') return
    invalidateReview()
    for (const key of ['general','lunch','dinner'] as const) generation.current[key]++
    setCashoutLink(snapshot.review.context?.cashout ?? null); setRefill(false); filled.current = snapshot.review.context?.cashout ? { ...snapshot.review.form } : {}; setForm({ ...snapshot.review.form, day: weekday(snapshot.review.form.date) }); setFiles({ general: null, lunch: null, dinner: null })
    setValidation({ general: UNCHECKED, lunch: UNCHECKED, dinner: UNCHECKED }); setFileReset(value => value + 1)
    setReview(snapshot.review); setOutput(snapshot.output); setAcknowledged(false); setResumed(true); setIssues([])
    parsed.current = {}; setStage('review'); setOpen(true); setStatus({ key: 'salesStages.restored' })
  }
  useImportResume('sales', restoreSnapshot)

  function clear(next = EMPTY_FORM) {
    invalidateReview()
    for (const key of ['general','lunch','dinner'] as const) generation.current[key]++
    parsed.current = {}; setStage('files'); setCashoutLink(null); setRefill(false); filled.current = {}; setForm(next); setFiles({ general: null, lunch: null, dinner: null })
    setValidation({ general: UNCHECKED, lunch: UNCHECKED, dinner: UNCHECKED }); setIssues([]); setResumed(false); setFileReset(value => value + 1)
  }
  const started = useRef('')
  useEffect(() => {
    if (!start || started.current === start.nonce) return
    started.current = start.nonce
    if (start.snapshot) { restoreSnapshot(start.snapshot); return }
    const [firstName, ...rest] = start.name.split(/\s+/)
    clear({ ...EMPTY_FORM, firstName, lastName: rest.join(' '), date: start.start, day: weekday(start.start), location: LOCATIONS.find(location => importStore(location) === start.store) ?? '' })
    setOpen(true)
  }, [start])  // eslint-disable-line react-hooks/exhaustive-deps -- each nonce opens once
  async function close(show: 'sheets' | 'saved') {
    if (busy || !isSaved && !await confirmation.ask({ key: 'sheets.closeWarning' }, true)) return
    clear(); setOpen(false); onClose(show)
  }

  const cashIssues = (['amDeposit', 'pmDeposit', 'amOverShort', 'pmOverShort'] as const).filter(name => form[name].trim() && sourceNumber(form[name]) === null)
  const canAccept = !!businessDate(form.date) && !!importStore(form.location) && !!review && acknowledged && !cashIssues.length && !(needsContextReview(review.context, review.form.date, importStore(review.form.location)) && !review.context?.reason.trim())
  const ready = Object.values(validation).every(value => value.valid && !value.checking)

  const isSaved = !!output && savedOutput === output
  const editCash = () => { setStage('files'); setTimeout(() => focusField('sc-amDeposit'), 0) }
  return (
    <InternalTheme><div className={styles.workspace} data-sales-stage={stage}>
      <div className={`${kit.bar} print:hidden`}><div><p className="font-medium">{tr('sheets.working', { context: [opened, `${form.firstName} ${form.lastName}`.trim()].filter(Boolean).join(' · ') })}</p></div>
        <div><Button disabled={busy} onClick={() => void close('sheets')}>{tr('sheets.close')}</Button></div></div>
      <SheetHeading step={stage === 'files' ? 'fill' : stage === 'review' ? 'review' : 'ready'}>{review && stage !== 'files' && <Button icon="print" onClick={() => window.print()}>{tr('common.print')}</Button>}</SheetHeading>
      {confirmation.dialog}
      <ErrorSummary issues={issues} />
      <fieldset hidden={stage !== 'files'} disabled={busy} className="min-w-0"><Paper emphasis="active"><PaperSheet title={tr('sheets.sales.title')}>
        <div className={kit.visit}>
          <SheetRow>
            <SheetLine label={tr('sheets.paper.store')} id="sc-location" grow={2}><select id="sc-location" aria-describedby={issues.some(issue => issue.fieldId === 'sc-location') ? 'sc-location-summary-error' : undefined} aria-invalid={issues.some(issue => issue.fieldId === 'sc-location') || undefined} name="location" value={form.location} onChange={handleInput}>
              <option value="" disabled>{tr('imports.selectLocation')}</option>
              {LOCATIONS.map(l => <option key={l} value={l}>{l}</option>)}
            </select></SheetLine>
          </SheetRow>
          <SheetRow>
            <SheetLine label={tr('sheets.paper.date')} id="sc-date"><input id="sc-date" aria-describedby={issues.some(issue => issue.fieldId === 'sc-date') ? 'sc-date-summary-error' : undefined} aria-invalid={issues.some(issue => issue.fieldId === 'sc-date') || undefined} name="date" type="date" value={form.date} onChange={handleInput} /></SheetLine>
            <SheetLine label={tr('imports.day')} id="sc-day"><input id="sc-day" name="day" value={form.day ? tr(`weekday.${form.day.toLowerCase()}` as TranslationKey) : ''} readOnly /></SheetLine>
          </SheetRow>
          <SheetRow>
            <SheetLine label={tr('imports.firstName')} id="sc-first"><input id="sc-first" name="firstName" value={form.firstName} onChange={handleInput} autoComplete="given-name" /></SheetLine>
            <SheetLine label={tr('imports.lastName')} id="sc-last"><input id="sc-last" name="lastName" value={form.lastName} onChange={handleInput} autoComplete="family-name" /></SheetLine>
          </SheetRow>
        </div>
        <section className={kit.section}><h4>{tr('sheets.sales.files')}</h4><div className={kit.files}>
          {(['general', 'lunch', 'dinner'] as FileKey[]).map(key => (
            <SourceFileInput key={`${key}:${fileReset}`} id={`sc-file-${key}`} label={`imports.${key}`} accept=".xlsx,.xls,.csv"
              beforeReplace={() => files[key] || review ? confirmation.ask({ key: 'importRetention.replaceWarning' }, true) : Promise.resolve(true)}
              file={files[key]} validation={validation[key]} disabled={busy} onFile={file => { void selectFile(key, file) }} />
          ))}
        </div></section>
        <section className={kit.section}><h4>{tr('sheets.sales.paper')}</h4>
          <div className="mb-3 print:hidden">{loadCashout
            ? <Button icon="cash" disabled={busy} onClick={fillFromCashout}>{tr('imports.fillCashout')}</Button>
            : <p className="text-sm">{tr('imports.unlockCashout')}</p>}</div>
          <table className={kit.ruled}><tbody>{([
            ['amDeposit', 'sheets.sales.amDeposit'], ['pmDeposit', 'sheets.sales.pmDeposit'], ['amOverShort', 'sheets.sales.amOver'], ['pmOverShort', 'sheets.sales.pmOver'],
          ] as const).map(([name, label]) => <tr key={name}>
            <th scope="row"><label htmlFor={`sc-${name}`}>{tr(label)}</label></th>
            <td className={`${kit.entry} ${name.endsWith('OverShort') ? signClass(sourceNumber(form[name])) : ''}`}>
              <input id={`sc-${name}`} aria-invalid={cashIssues.includes(name) || undefined} aria-describedby={cashIssues.includes(name) ? `sc-${name}-error` : undefined} name={name} inputMode="decimal" autoComplete="off" value={form[name]} onChange={handleInput} />
              {cashIssues.includes(name) && <p id={`sc-${name}-error`} role="alert">{tr(name.endsWith('Deposit') ? 'importValidation.manualDeposit' : 'importValidation.manualDifference', { shift: name.startsWith('am') ? 'AM' : 'PM' })}</p>}
            </td>
          </tr>)}</tbody></table>
        </section>
      </PaperSheet></Paper>
      <div className={styles.actions}><Button id="sc-prepare" onClick={() => { if (cashIssues.length) focusField(`sc-${cashIssues[0]}`); else if (review) setStage('review'); else void handlePrepare() }} disabled={!review && !ready || busy} variant="primary">{tr('sheets.review')}</Button></div>
      </fieldset>
      <p id="sc-status" role="status" className="mt-2 mb-5 text-sm text-gray-700 print:hidden">{status ? tr(status.key, status.params) : null}</p>

      {review && stage !== 'files' && <Paper emphasis="active"><SalesPage review={review} /></Paper>}
      <fieldset hidden={stage !== 'review'} disabled={busy} className="min-w-0 print:hidden">{review && <SalesReview onEditCash={editCash} onEditContext={() => { setStage('files'); setTimeout(() => focusField('sc-location'), 0) }} onReason={reason => { if (reason === review.context?.reason) return; editVersion.current++; setReview({ ...review, context: { ...(review.context ?? { policy: 'DEC-01-v1', sources: ['general','lunch','dinner'].map(slot => ({ slot, dates: [], stores: [], uncertain: true })), cashout: null }), reason } }); setOutput(null); setAcknowledged(false); setDeviceSaved(false) }} review={review} acknowledged={acknowledged} onAcknowledge={setAcknowledged} />}</fieldset>
      <div hidden={stage !== 'review'} className={styles.actions}>
        <Button onClick={() => setStage('files')} disabled={busy}>{tr('sheets.edit')}</Button>
        <Button id="sc-accept" onClick={() => void handleConvert()} disabled={!canAccept || busy} variant="primary">{tr('sheets.accept')}</Button>
      </div>
      <div hidden={stage !== 'report'}>
        {output && <p className="mt-3 break-all">{output.filename}</p>}
        {isSaved && <p className="mt-3">{tr('sheets.reportSaved')}</p>}
        <div className={styles.actions}>
          <Button onClick={() => setStage('review')} disabled={busy}>{tr('salesStages.backReview')}</Button>
          <Button id="sc-download" onClick={() => void handleConvert(true)} disabled={!canAccept || busy || !output} variant={isSaved || !token ? 'primary' : undefined}>{tr('salesStages.download')}</Button>
          {isSaved && <Button data-sheet-done disabled={busy} onClick={() => void close('saved')}>{tr('sheets.seeSaved')}</Button>}
        </div>
      </div>
      <div hidden={stage !== 'report'} className="print:hidden"><ImportHistory sources={Object.values(files).filter((file): file is File => !!file)} token={token} context={context} snapshot={snapshot} preparer={`${form.firstName} ${form.lastName}`.trim()} accepted={acknowledged} busy={busy} onSaved={record => { setSavedOutput(output); onSaved(record) }} /></div>
      <details className={`${kit.checks} print:hidden`}><summary>{tr('importRetention.recovery')}</summary>
      <ImportRecovery context={context} preparer={`${form.firstName} ${form.lastName}`.trim()} snapshot={snapshot}
        hasWork={Object.values(form).some(Boolean) || Object.values(files).some(Boolean) || !!review} busy={busy} onRestore={restoreSnapshot} onSaved={setDeviceSaved} />
      </details>
    </div></InternalTheme>
  )
}
