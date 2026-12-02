'use client'

import { useEffect, useRef, useState } from 'react'
import { checkWorkerVersion, needsWorkerUpdate, type WorkerVersion } from '@/lib/internal-tools/worker-version'
import { useInternalLanguage } from './InternalLanguage'
import { Icon } from './ui/Icon'
import { Button } from './ui/controls'
import styles from './shell.module.css'

/**
 * Tells an unlocked manager when the live Worker is not the one this site was
 * built for: the site deploys on merge, the Worker only when someone pastes
 * worker/dashboard.js into Cloudflare. Hidden when versions match, when the
 * check fails, and for local or loopback APIs.
 */
export default function WorkerVersionNotice({ themeClassName }: { themeClassName: string }) {
  const { t } = useInternalLanguage()
  const [version, setVersion] = useState<WorkerVersion | null>(null)
  const [open, setOpen] = useState(false)
  const [checking, setChecking] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    let live = true
    checkWorkerVersion().then(result => { if (live) setVersion(result) })
    return () => { live = false }
  }, [])

  useEffect(() => {
    if (!open || !dialog.current) return
    const element = dialog.current
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element.showModal(); element.querySelector('button')?.focus()
    return () => { element.close(); trigger?.isConnected && trigger.focus() }
  }, [open])

  async function recheck() {
    setChecking(true)
    const result = await checkWorkerVersion({ fresh: true })
    setChecking(false)
    // Keep the dialog showing the last known mismatch if the check itself failed.
    if (result.state !== 'unknown') setVersion(result)
    if (!needsWorkerUpdate(result) && result.state !== 'unknown') setOpen(false)
  }

  if (!version || !needsWorkerUpdate(version)) return null
  return <>
    <button type="button" className={styles.versionFlag} onClick={() => setOpen(true)} aria-haspopup="dialog" data-worker-version={version.state}>
      <Icon name="warning" size={18} /><span>{t('shell.worker.flag')}</span>
    </button>
    <div className={`${themeClassName} ${styles.versionLayer}`}>
      <dialog ref={dialog} className={styles.help} aria-labelledby="worker-version-title" data-worker-version-dialog
        onCancel={event => { event.preventDefault(); setOpen(false) }}>
        <h2 id="worker-version-title">{t('shell.worker.title')}</h2>
        <p>{t(version.state === 'behind' ? 'shell.worker.behind' : 'shell.worker.different')}</p>
        <p>{t('shell.worker.risk')}</p>
        <ol className={styles.versionSteps}>
          <li>{t('shell.worker.step1')}</li>
          <li>{t('shell.worker.step2')}</li>
          <li>{t('shell.worker.step3')}</li>
        </ol>
        <dl className={styles.versionBuilds}>
          <dt>{t('shell.worker.expected')}</dt><dd><code>{version.expected}</code></dd>
          <dt>{t('shell.worker.live')}</dt><dd>{version.live ? <code>{version.live}</code> : t('shell.worker.noBuild')}</dd>
        </dl>
        <div className={styles.versionActions}>
          <Button onClick={() => setOpen(false)}>{t('session.dismiss')}</Button>
          <Button variant="primary" icon="check" busy={checking} onClick={recheck}>{t('shell.worker.recheck')}</Button>
        </div>
      </dialog>
    </div>
  </>
}
