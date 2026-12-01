'use client'

import type { ReactNode } from 'react'
import type { BuildRequest } from '@/lib/scheduler/assistant'
import type { BuildPreview } from '@/lib/scheduler/make'
import type { ScheduleSource } from './AssistantSchedule'
import { useInternalLanguage } from './InternalLanguage'
import styles from './assistant-chat.module.css'

/** A finished preview. It's made in the browser and kept in the message, so it's never rebuilt. */
export type BuiltPart = { kind: 'built'; request: BuildRequest; preview: BuildPreview; requestsUnconfirmed: boolean }

/** Shows what was asked for and what would change. It can be applied once, to the same draft, while its station is on screen. */
export default function AssistantBuild({ part, requestLines, changeLines, reasonLines, scope, stationName, source, sentKey, applied, onApplied, onOpen }: {
  part: BuiltPart; requestLines: ReactNode[]; changeLines: ReactNode[]; reasonLines: ReactNode[]
  scope: ReactNode; stationName: string; source: ScheduleSource | undefined; sentKey: string
  applied: boolean; onApplied: () => void; onOpen: () => void
}): ReactNode {
  const { t } = useInternalLanguage()
  const { preview, request } = part
  const asked = <ul className={styles.asked}>{requestLines.map((line, index) => <li key={index}>{line}</li>)}</ul>
  if (preview.status === 'failed') return <div className={styles.part} data-build-preview="failed">
    {scope}{asked}
    <div role="alert" className={styles.error}>
      <p>{t('chat.build.failed')}</p>
      <ul>{reasonLines.map((line, index) => <li key={index}>{line}</li>)}</ul>
    </div>
  </div>

  const away = !source?.active
  const stale = !!source && source.draftKey !== sentKey
  const { doubles, fewestHours, mostHours, keptFromReference } = preview.summary
  return <div className={styles.part} data-build-preview="ready">
    {scope}{asked}
    <p>{t('chat.build.summary', { doubles, fewest: fewestHours, most: mostHours })}</p>
    {request.strategy === 'similarWeek' && <p>{t('chat.build.matched', { count: keptFromReference })}</p>}
    {changeLines.length ? <details className={styles.changes}>
      <summary>{t('chat.build.changed', { count: changeLines.length })}</summary>
      <ul>{changeLines.map((line, index) => <li key={preview.changes[index].slotId} data-slot={preview.changes[index].slotId}>{line}</li>)}</ul>
    </details> : <p>{t('chat.build.changed', { count: 0 })}</p>}
    {part.requestsUnconfirmed && <p className={styles.error}>{t('chat.build.unconfirmed')}</p>}
    <div className={styles.actions}>
      <button type="button" className={styles.primary} disabled={applied || away || stale || source.disabled}
        onClick={() => { if (source) { onApplied(); source.applyBuild(preview) } }}>{t('planning.ai.apply')}</button>
      {away && !applied && <button type="button" onClick={onOpen}>{t('chat.goToStation', { station: stationName })}</button>}
    </div>
    {applied && <p className={styles.small}>{t('chat.applied')}</p>}
    {!applied && stale && <p role="alert" className={styles.error}>{t('planning.ai.stale')}</p>}
  </div>
}
