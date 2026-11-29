'use client'

import { useEffect, useState } from 'react'
import { useInternalLanguage } from './InternalLanguage'
import { EmptyState, focusField } from './Feedback'
import { Button } from './ui/controls'
import { Icon } from './ui/Icon'
import { downloadDraftSource } from './DraftChooser'
import { NO_FILTER, SAVED_FORM_TYPES, isFiltered, type SavedFormFilter, type SavedFormRow } from '@/lib/forms'
import { combineForms, filterFormDrafts, formDraftPerson, isSavedFormType, listFormDrafts, type FormDraftList, type ReadyFormDraftSource } from '@/lib/internal-tools/form-drafts'
import styles from './forms-list.module.css'

const STATUSES = ['', 'saved', 'draft'] as const

/** Saved records and this device's drafts in one searchable list; `list` null with `failed` means the last load did not arrive. */
export default function FormsList({ list, failed, loading, busy, filter, setFilter, refreshKey, onRefresh, onOpen, onDelete, onResume }: {
  list: SavedFormRow[] | null
  failed: boolean
  loading: boolean
  busy: boolean
  filter: SavedFormFilter
  setFilter: (update: (filter: SavedFormFilter) => SavedFormFilter) => void
  refreshKey: unknown
  onRefresh: () => void
  onOpen: (row: SavedFormRow) => void
  onDelete: (row: SavedFormRow) => void
  onResume: (source: ReadyFormDraftSource) => void
}) {
  const { t } = useInternalLanguage()
  const [device, setDevice] = useState<FormDraftList | null>(null)
  const [revision, setRevision] = useState(0)
  const change = (patch: Partial<SavedFormFilter>) => setFilter(current => ({ ...current, ...patch }))
  useEffect(() => {
    const read = () => {
      try { setDevice(listFormDrafts(localStorage)) }
      catch { setDevice({ state: 'unavailable', sources: [] }) }
    }
    read()
    window.addEventListener('storage', read)
    return () => window.removeEventListener('storage', read)
  }, [revision, refreshKey])
  const ready = device?.sources.filter((source): source is ReadyFormDraftSource => source.state === 'ready') ?? []
  const unfinished = ready.filter(source => !source.draft.payload.savedId)
  const copies = filterFormDrafts(ready.filter(source => !!source.draft.payload.savedId), filter)
  const unreadable = device?.sources.filter(source => source.state === 'unreadable') ?? []
  const shown = combineForms(list ?? [], unfinished, filter)
  const total = (list?.length ?? 0) + unfinished.length
  // Never report a count or an empty list while the saved half is missing, unless only drafts were asked for.
  const known = filter.status === 'draft' ? !!device : !!list
  const refresh = () => { setRevision(value => value + 1); onRefresh() }
  const resume = (source: ReadyFormDraftSource) => <div className={styles.rowActions}>
    <Button disabled={busy} onClick={() => onResume(source)}>{t('formsDrafts.resume')}</Button>
    <Button variant="quiet" onClick={() => downloadDraftSource(source.raw)}>{t('formsDrafts.download')}</Button>
  </div>
  return <section aria-labelledby="forms-list-title" className={styles.library}>
    <h2 id="forms-list-title" className="sr-only">{t('formsWorkspace.saved')}</h2>
    <div role="group" aria-label={t('forms.status')} className={styles.statuses}>{STATUSES.map(status =>
      <button key={status} type="button" data-forms-status={status || 'all'} aria-pressed={filter.status === status} onClick={() => change({ status })}>{t(`forms.status.${status || 'all'}`)}</button>)}</div>
    <div className={styles.filters}>
      <div><label htmlFor="saved-forms-search">{t('forms.search')}</label><input id="saved-forms-search" type="search" value={filter.query} onChange={event => change({ query: event.target.value })}/></div>
      <div><label htmlFor="saved-forms-type">{t('forms.type')}</label><select id="saved-forms-type" value={filter.type} onChange={event => change({ type: event.target.value as SavedFormFilter['type'] })}><option value="">{t('forms.allTypes')}</option>{SAVED_FORM_TYPES.map(type => <option key={type} value={type}>{t(`forms.type.${type}`)}</option>)}</select></div>
      <div><label htmlFor="saved-forms-store">{t('common.store')}</label><select id="saved-forms-store" value={filter.store} onChange={event => change({ store: event.target.value })}><option value="">{t('formsDrafts.allStores')}</option><option>CR2</option><option>CR3</option></select></div>
      <div><label htmlFor="saved-forms-from">{t('forms.from')}</label><input id="saved-forms-from" type="date" value={filter.from} max={filter.to || undefined} onChange={event => change({ from: event.target.value })}/></div>
      <div><label htmlFor="saved-forms-to">{t('forms.to')}</label><input id="saved-forms-to" type="date" value={filter.to} min={filter.from || undefined} onChange={event => change({ to: event.target.value })}/></div>
    </div>
    {filter.store && filter.status !== 'draft' && <p className={styles.note}>{t('forms.storeNote')}</p>}
    <div className={styles.summary}>
      <p role="status" aria-live="polite">{known ? t('forms.count', { shown: shown.length, total }) : loading ? t('common.loading') : ''}</p>
      <div className={styles.rowActions}>
        {isFiltered(filter) && <Button onClick={() => { setFilter(() => NO_FILTER); focusField('saved-forms-search') }}>{t('forms.clearFilters')}</Button>}
        <Button disabled={busy || loading} onClick={refresh}>{t('formsWorkspace.refresh')}</Button>
      </div>
    </div>
    {failed && filter.status !== 'draft' && <div role="alert" className={styles.failure}><p>✕ {t('forms.loadFailed')}</p><Button disabled={busy || loading} onClick={onRefresh}>{t('forms.retry')}</Button></div>}
    {device?.state === 'unavailable' && <p role="alert" className={styles.failure}>{t('formsDrafts.unavailable')}</p>}
    {known && !shown.length && <EmptyState message={{ key: total ? 'forms.noMatches' : 'forms.none' }}/>}
    {shown.length > 0 && <div className={styles.table}><table>
      <thead><tr><th>{t('forms.colDate')}</th><th>{t('forms.colStatus')}</th><th>{t('forms.colType')}</th><th>{t('forms.colEmployee')}</th><th>{t('forms.colDetails')}</th><th><span className="sr-only">{t('forms.colActions')}</span></th></tr></thead>
      <tbody>{shown.map(({ row, draft }) => {
        const named = { type: t(`forms.type.${row.type}`), employee: row.employee || t('formsDrafts.noPerson'), date: row.date }
        return <tr key={draft?.key ?? `${row.type}:${row.id}`} data-form-status={draft ? 'draft' : 'saved'} data-form-draft-key={draft?.key} data-form-draft-id={draft?.draft.id}>
          <td className={styles.date}>{row.date}{row.store && <span>{row.store}</span>}</td>
          <td><span className={styles.status}><Icon name={draft ? 'clock' : 'check'} size={18}/>{t(`forms.status.${draft ? 'draft' : 'saved'}`)}</span></td>
          <td>{named.type}</td>
          <td>{named.employee}</td>
          <td>{draft ? <>{t('formsDrafts.preparer', { preparer: draft.draft.preparer })}<span>{t('formsDrafts.updated', { time: new Date(draft.draft.updatedAt).toLocaleString() })}</span>{draft.upgraded && <span>{t('formsDrafts.upgraded')}</span>}</> : row.label}</td>
          <td>{draft ? resume(draft) : <div className={styles.rowActions}>
            <Button disabled={busy || loading} aria-label={t('forms.openNamed', named)} onClick={() => onOpen(row)}>{t('forms.open')}</Button>
            <Button variant="quiet" disabled={busy || loading} aria-label={t('forms.deleteNamed', named)} onClick={() => onDelete(row)}>{t('forms.delete')}</Button>
          </div>}</td>
        </tr>
      })}</tbody>
    </table></div>}
    {unfinished.length > 0 && filter.status !== 'saved' && <p className={styles.note}>{t('formsDrafts.deviceOnly')}</p>}
    {copies.length > 0 && <details data-form-saved-drafts><summary>{t('formsDrafts.savedCopies', { count: copies.length })}</summary><ul className={styles.rows}>{copies.map(source => <li key={source.key} data-form-draft-key={source.key}>
      <h3>{t(`forms.type.${source.formType}`)} · {source.draft.context.storeId} · {source.draft.context.businessDate}</h3>
      <p>{formDraftPerson(source) || t('formsDrafts.noPerson')} · {t('formsDrafts.preparer', { preparer: source.draft.preparer })}</p>
      <p>{t('formsDrafts.savedCopy', { id: source.draft.payload.savedId! })}</p>
      {resume(source)}
    </li>)}</ul></details>}
    {unreadable.length > 0 && <details data-form-draft-recovery><summary>{t('formsDrafts.recovery', { count: unreadable.length })}</summary><ul className={styles.rows}>{unreadable.map(source => <li key={source.key}>
      <h3>{isSavedFormType(source.formType) ? t(`forms.type.${source.formType}`) : t('formsDrafts.unknownType')}{source.context && ` · ${source.context.storeId} · ${source.context.businessDate ?? ''}`}</h3>
      <p>{t('formsDrafts.unreadable')}</p><code>{source.key}</code>
      <div className={styles.rowActions}><Button onClick={() => downloadDraftSource(source.raw)}>{t('formsDrafts.download')}</Button></div>
    </li>)}</ul></details>}
  </section>
}
