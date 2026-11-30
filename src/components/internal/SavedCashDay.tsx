'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { useInternalLanguage } from './InternalLanguage'
import { useCashCopyTransition } from './CashCopyTransition'
import { SavedCashDetail } from './CashOut'
import { Modal } from './SheetKit'
import { Button } from './ui/controls'
import { fetchSavedCashoutRecord, type CashoutStore } from '@/lib/cashout-store'
import type { SavedCashoutRecord } from '@/lib/cashout-record'
import { StoreAuthError } from '@/lib/schedule-store'
import styles from './forms-workspace.module.css'

/** A saved day opened from Drafts & saved. Saved figures stay read-only; changes start from a copy. */
export default function SavedCashDay({ store, date, token, onExpired, onBack }: { store: CashoutStore; date: string; token: string; onExpired: () => void; onBack: () => void }) {
  const { t } = useInternalLanguage(), copy = useCashCopyTransition()
  const [record, setRecord] = useState<SavedCashoutRecord | null>(null), [state, setState] = useState<'loading' | 'missing' | 'failed' | 'ready'>('loading')
  const [retry, setRetry] = useState(0), [copying, setCopying] = useState(false)
  useEffect(() => {
    let live = true
    setState('loading')
    fetchSavedCashoutRecord(store, date, token).then(found => { if (live) { setRecord(found); setState(found ? 'ready' : 'missing') } })
      .catch(caught => { if (!live) return; if (caught instanceof StoreAuthError) onExpired(); else setState('failed') })
    return () => { live = false }
  }, [store, date, token, retry, onExpired])
  return <section data-cash-day={`${store}:${date}`}>
    <div className="print:hidden"><div className={styles.actions}>
      <Button onClick={onBack}>{t('formsWorkspace.back')}</Button>
      {record && <><Button icon="print" onClick={() => window.print()}>{t('common.print')}</Button><Button onClick={() => setCopying(true)}>{t('cash.lookup.editCopy')}</Button></>}
    </div></div>
    {state === 'loading' && <p role="status">{t('common.loading')}</p>}
    {state === 'missing' && <p role="status">{t('cash.lookup.missing')}</p>}
    {state === 'failed' && <div role="alert"><p>{t('cash.lookup.recordFailed')}</p><Button onClick={() => setRetry(value => value + 1)}>{t('reports.retry')}</Button></div>}
    {record && state === 'ready' && <SavedCashDetail record={record}/>}
    {record && copying && <CopyDay record={record} onClose={() => setCopying(false)} copy={copy.copy}/>}
  </section>
}

function CopyDay({ record, copy, onClose }: { record: SavedCashoutRecord; copy: (record: SavedCashoutRecord, preparer: string) => Promise<boolean>; onClose: () => void }) {
  const { t } = useInternalLanguage(), [name, setName] = useState(''), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true); setFailed(false)
    try { if (await copy(record, name.trim())) onClose(); else setFailed(true) } finally { setBusy(false) }
  }
  return <Modal title={t('cash.lookup.editCopy')} onClose={() => { if (!busy) onClose() }}><form onSubmit={submit}>
    <p className="my-3">{t('cash.lookup.destination', { store: record.store, date: record.date })}</p>
    <label htmlFor="cash-copy-preparer">{t('files.yourName')}</label><input id="cash-copy-preparer" value={name} maxLength={120} autoComplete="name" required onChange={event => setName(event.target.value)}/>
    {failed && <p role="alert" className="mt-3">{t('cash.lookup.copyFailed')}</p>}
    <Button type="submit" variant="primary" className="mt-4" disabled={busy || !name.trim()}>{t('cash.lookup.createCopy')}</Button>
  </form></Modal>
}
