'use client'

import Link from 'next/link'
import { BackNavigation } from '@/components/BackNavigation'
import { isRestaurantId } from '@/data/restaurants'
import { useManagerSession } from './ManagerSession'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { LanguageControls, useInternalLanguage } from './InternalLanguage'
import { useShellTasks } from './ShellTask'
import { preloadSales, salesCache } from '@/lib/sales-cache'
import { salesSession } from '@/lib/sales-session'
import { MovingNavigation } from './ui/MovingNavigation'
import { Button } from './ui/controls'
import type { IconName } from './ui/Icon'
import type { TranslationKey } from '@/lib/internal-tools/i18n'
import dynamic from 'next/dynamic'
import WorkerVersionNotice from './WorkerVersionNotice'
import styles from './shell.module.css'

// The chat mounts only after a manager unlocks, and it brings zod (about 400 KB)
// for its reply schemas. Loading it on demand keeps that off every first visit.
const AssistantChat = dynamic(() => import('./AssistantChat'), { ssr: false })

const destinations = [
  { id: 'dashboard', icon: 'home', href: '/internal' },
  { id: 'cash', icon: 'cash', href: '/internal/bookkeeping#cash-out' },
  { id: 'inventory', icon: 'inventory', href: '/internal/inventory' },
  { id: 'schedule', icon: 'calendar', href: '/scheduler-demo' },
  { id: 'reports', icon: 'report', href: '/internal/reports' },
  { id: 'forms', icon: 'form', href: '/internal/forms' },
] as const
const reportTabs = ['sales', 'hours', 'comparison']
const base = (process.env.NEXT_PUBLIC_BASE_PATH ?? '').replace(/\/$/, '')

export default function InternalShell({ children, themeClassName }: { children: ReactNode; themeClassName: string }) {
  const pathname = usePathname().replace(/\/$/, '').replace(/\.html$/, '')
  const [hash, setHash] = useState('')
  const [localPath, setLocalPath] = useState('')
  useEffect(() => {
    const update = () => {
      const next = window.location.hash.slice(1)
      if (!next || ['cash-out', 'count', 'saved'].includes(next) || reportTabs.includes(next)) setHash(next)
      setLocalPath(window.location.pathname)
    }
    update(); window.addEventListener('hashchange', update); window.addEventListener('popstate', update)
    return () => { window.removeEventListener('hashchange', update); window.removeEventListener('popstate', update) }
  }, [pathname])
  const scheduling = /(?:^|\/)scheduler-demo(?:\/[^/]+)?$/.test(pathname)
  const station = scheduling && isRestaurantId(pathname.split('/').pop()) ? pathname.split('/').pop() : null
  const section = scheduling ? 'schedule' : pathname.endsWith('/bookkeeping') ? 'cash'
    : pathname.endsWith('/cash-history') ? 'cash' : (pathname.endsWith('/reports') || pathname.endsWith('/import-history')) ? 'reports' : pathname.endsWith('/inventory') ? 'inventory' : pathname.endsWith('/forms') || pathname.endsWith('/files') ? 'forms'
    : pathname.endsWith('/qr-generator') ? 'qr' : pathname.endsWith('/ui-gallery') ? 'gallery' : 'dashboard'
  const taskId = station ? `schedule-${station}` : pathname.endsWith('/import-history') ? 'import-history' : pathname.endsWith('/cash-history') ? 'cash-history' : pathname.endsWith('/bookkeeping') && reportTabs.includes(hash) ? hash : section
  const session = useManagerSession()
  // Start loading Toast sales for the sales code's stores as soon as it's entered, so Reports opens ready.
  const sales = useSyncExternalStore(salesSession.subscribe, salesSession.getSnapshot, salesSession.getSnapshot)
  useEffect(() => {
    if (sales.token) preloadSales(sales.token, sales.stores)
    else salesCache.clear()
  }, [sales])
  // Leaving the internal tools forgets the sales code, like the manager code (memory only, shared computers).
  useEffect(() => () => salesSession.expire(), [])
  const tasks = useShellTasks()
  const metadata = tasks[taskId]
  const access = (section === 'cash' ? metadata : undefined) ?? tasks[section === 'reports' ? 'bookkeeping' : section]
  const detailed = (section === 'forms' && access?.onLock ? (tasks['forms-context'] ?? tasks['forms-record']) : undefined)
    ?? (section === 'reports' && pathname.endsWith('/reports') && session.token ? tasks['reports-context'] : undefined)
  const { t } = useInternalLanguage()
  const context = section === 'schedule' && !session.token ? undefined : detailed?.context ?? metadata?.context
  const title = t(`shell.${section}` as TranslationKey)
  const items = useMemo(() => destinations.map(item => ({ ...item, icon: item.icon as IconName,
    href: /\/bookkeeping(?:\.html)?\/?$/.test(localPath) && item.id === 'cash'
      ? `${localPath}#${item.id === 'cash' ? 'cash-out' : 'sales'}` : base + item.href,
    label: t(`shell.${item.id}` as TranslationKey) })), [t, localPath])
  const root = useRef<HTMLDivElement>(null)
  const header = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const element = header.current
    if (!element) return
    const measure = () => root.current?.style.setProperty('--internal-banner-height',
      `${getComputedStyle(element).position === 'sticky' ? element.offsetHeight : 0}px`)
    measure(); const observer = new ResizeObserver(measure); observer.observe(element)
    window.addEventListener('resize', measure)
    return () => { observer.disconnect(); window.removeEventListener('resize', measure) }
  }, [])
  const [help, setHelp] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!help || !dialog.current) return
    const element = dialog.current
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    element.showModal(); element.querySelector('button')?.focus()
    return () => { element.close(); trigger?.isConnected && trigger.focus() }
  }, [help])
  return <div ref={root} className={styles.shell} data-internal-shell data-shell-ready={localPath ? 'true' : undefined}>
    <a className={styles.skip} href="#internal-workspace" onClick={event => {
      event.preventDefault(); document.getElementById('internal-workspace')?.focus()
    }}>{t('shell.skip')}</a>
    <header ref={header} className={`${themeClassName} ${styles.header}`} data-internal-banner data-shell-chrome>
      <Link className={styles.brand} href={`${base}/internal`}>CHINA ROSE <span>/ {t('shell.identity')}</span></Link>
      <div className={styles.controls}>
        <BackNavigation inline label={t('navigation.back')} fallbackHref={station ? '/scheduler-demo' : section === 'dashboard' ? '/' : '/internal'} />
        <LanguageControls appearance="shell" />
        <Button onClick={() => setHelp(true)} aria-haspopup="dialog">{t('shell.help')}</Button>
        <Button icon="lock" data-shell-lock disabled={!session.token} onClick={session.lock}
          title={!session.token ? t('shell.noAccess') : undefined}>{t('session.lock')}</Button>
      </div>
      <div className={styles.context} data-shell-context><strong>{title}</strong><span>{context || t(`shell.context.${section}` as TranslationKey)}</span>
        {session.token && <WorkerVersionNotice themeClassName={themeClassName} />}</div>
    </header>
    <div className={styles.layout}>
      <aside className={`${themeClassName} ${styles.rail}`} data-shell-chrome>
        <MovingNavigation items={items} selectedId={section} label={t('shell.navigation')} />
      </aside>
      <div id="internal-workspace" tabIndex={-1} className={styles.content}>{children}</div>
    </div>
    {/* Remounts when access changes, so locking clears the chat. */}
    {session.token && <div className={`${themeClassName} ${styles.assistant}`} data-assistant-layer><AssistantChat key={session.generation} token={session.token} onDenied={session.expire} /></div>}
    <div className={themeClassName}>
      <dialog ref={dialog} className={styles.help} aria-labelledby="internal-help-title"
        onCancel={event => { event.preventDefault(); setHelp(false) }}>
        <h2 id="internal-help-title">{t('shell.help')} · {title}</h2>
        <p>{t(`shell.help.${section}` as TranslationKey)}</p>
        <p>{t('entry.help')}</p>
        <Button onClick={() => setHelp(false)}>{t('shell.closeHelp')}</Button>
      </dialog>
    </div>
  </div>
}
