'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useInternalLanguage } from './InternalLanguage'
import { Button } from './ui/controls'
import { Icon } from './ui/Icon'
import paper from './paper-form.module.css'
import forms from './forms-workspace.module.css'
import kit from './sheet-kit.module.css'
import { formatCents } from '@/lib/cashout'

/** Shared by Forms and Cash: the store is asked once per device, never guessed. */
export const STORE_KEY = 'cr-forms-store'

/** The paper frame the original forms use: logo, title, ruled lines. */
export function PaperSheet({ title, children }: { title: string; children: ReactNode }) {
  return <div className={paper.content}><article className={paper.sheet}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/imgs/china-rose-logo.png`} alt="China Rose" className={paper.logo}/>
    <h3 className={paper.title}>{title}</h3>
    {children}
  </article></div>
}
export const SheetRow = ({ children }: { children: ReactNode }) => <div className={paper.row}>{children}</div>
/** A label and a ruled line. With `id` the line holds that control; otherwise it shows text. */
export function SheetLine({ label, id, grow = 1, children }: { label: string; id?: string; grow?: number; children?: ReactNode }) {
  return <div className={paper.cell} style={{ flexGrow: grow }}><div className={paper.line}>
    {id ? <label htmlFor={id} className={paper.label}>{label}</label> : <span className={paper.label}>{label}</span>}
    <span className={paper.fill}>{id ? children : <span className={paper.answer}>{children}</span>}</span>
  </div></div>
}
/** CR2 / CR3 with the sheet's store circled, as on the complaint form. */
export function StoreMark({ store }: { store: string }) {
  return <>{['CR2', 'CR3'].map((item, index) => <span key={item}>{index > 0 && <span aria-hidden="true"> / </span>}
    {item === store || store === 'both' ? <strong className={paper.circled}>{item}</strong> : <span aria-hidden="true" className={paper.plainStore}>{item}</span>}</span>)}</>
}
export const signClass = (value: number | null) => value === null || value === 0 ? '' : value > 0 ? kit.over : kit.under
/** An over/short amount: green with + when over, red with - when under, plain at zero, a dash when it can't be worked out. */
export function SignedCell({ cents }: { cents: number | null }) {
  const { t } = useInternalLanguage()
  return <td className={`${kit.number} ${signClass(cents)}`} data-sign={!cents ? undefined : cents > 0 ? 'over' : 'under'}>
    <span data-cash-money title={cents === null ? t('cash.missingFigure') : undefined}>{cents === null ? '—' : `${cents > 0 ? '+' : ''}${formatCents(cents)}`}</span></td>
}
export const paperDate = (date: string) => date.replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$2/$3/$1')

/** The step heading every sheet shares; it takes focus when the step changes. */
export function SheetHeading({ step, children }: { step: 'fill' | 'review' | 'ready'; children?: ReactNode }) {
  const { t } = useInternalLanguage()
  const heading = useRef<HTMLHeadingElement>(null), first = useRef(true)
  useEffect(() => { if (first.current) first.current = false; else heading.current?.focus() }, [step])
  // The row's own display would win over print:hidden, so a wrapper hides it on paper.
  return <div className="print:hidden"><div className={forms.actions}><h3 ref={heading} tabIndex={-1} data-sheet-step={step}>{t(`sheets.step.${step}`)}</h3>{children}</div></div>
}
export function Modal({ title, children, onClose, footer = true }: { title: string; children: ReactNode; onClose: () => void; footer?: boolean }) {
  const { t } = useInternalLanguage(), dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { const trigger = document.activeElement as HTMLElement | null, element = dialog.current!; element.showModal(); return () => { element.close(); if (trigger?.isConnected) trigger.focus() } }, [])
  return <dialog ref={dialog} className={forms.modal} aria-label={title} onCancel={event => { event.preventDefault(); onClose() }}><h2>{title}</h2>{children}{footer && <div className={forms.modalFooter}><Button onClick={onClose}>{t('feedback.cancel')}</Button></div>}</dialog>
}

/** A small button for work that's still open elsewhere. Its window lists each one, and the whole item opens it. */
export function StillOpen({ items }: { items: { id: string; title: string; context: string; onOpen: () => void }[] }) {
  const { t } = useInternalLanguage(), [open, setOpen] = useState(false)
  return <>
    <Button icon="bell" data-still-open aria-haspopup="dialog" onClick={() => setOpen(true)}>{t('sheets.stillOpenCount', { count: items.length })}</Button>
    {open && <Modal title={t('sheets.stillOpen')} onClose={() => setOpen(false)}><ul className={kit.notices}>{items.map(item => <li key={item.id}>
      <button type="button" data-still-open-item={item.id} onClick={() => { setOpen(false); item.onOpen() }}>
        <span><span className={kit.noticeTitle}>{item.title}</span><span>{item.context}</span></span><Icon name="arrow"/></button>
    </li>)}</ul></Modal>}
  </>
}
