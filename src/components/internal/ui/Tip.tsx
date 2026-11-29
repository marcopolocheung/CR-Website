'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { internalThemeClassName } from './Theme'
import styles from './ui.module.css'

// Only one tip is open at a time, so its details can't be read against the wrong label.
let closeCurrent: (() => void) | null = null

/** Details shown on hover, keyboard focus or tap. Drawn on the page body, so scrolling areas and panels can't cut it off. */
export function Tip({ content, children, label, className = '', tabIndex, onKeyDown, kind }: {
  content: ReactNode; children: ReactNode; label: string; className?: string; tabIndex?: number; kind?: string
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void
}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const touch = useRef(false)
  const [open, setOpen] = useState(false)
  const [close] = useState(() => () => { clearTimeout(timer.current); setOpen(false) })
  function show() {
    clearTimeout(timer.current)
    if (closeCurrent !== close) closeCurrent?.()
    closeCurrent = close
    setOpen(true)
  }
  // The delay lets the pointer reach the tip without closing it.
  function hideSoon() { clearTimeout(timer.current); timer.current = setTimeout(close, 120) }

  useEffect(() => () => { clearTimeout(timer.current); if (closeCurrent === close) closeCurrent = null }, [close])
  useLayoutEffect(() => {
    const tip = box.current, anchor = trigger.current?.getBoundingClientRect()
    if (!open || !tip || !anchor) return
    const left = anchor.left + anchor.width / 2 - tip.offsetWidth / 2
    const above = anchor.top - tip.offsetHeight - 6
    tip.style.left = `${Math.max(8, Math.min(left, document.documentElement.clientWidth - tip.offsetWidth - 8))}px`
    tip.style.top = `${above >= 8 ? above : Math.max(8, Math.min(anchor.bottom + 6, window.innerHeight - tip.offsetHeight - 8))}px`
  })
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!trigger.current?.contains(target) && !box.current?.contains(target)) close()
    }
    const escape = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') close() }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open, close])

  return <>
    <button ref={trigger} type="button" className={`${styles.tipTrigger} ${className}`} aria-label={label} aria-describedby={open ? id : undefined}
      data-day-kind={kind} tabIndex={tabIndex} onKeyDown={onKeyDown}
      onPointerEnter={event => { if (event.pointerType === 'mouse') show() }}
      onPointerLeave={event => { if (event.pointerType === 'mouse') hideSoon() }}
      onPointerDown={event => { touch.current = event.pointerType !== 'mouse' }}
      onFocus={() => { if (!touch.current) show() }} onBlur={hideSoon}
      onClick={() => { if (touch.current && open) close(); else show(); touch.current = false }}>{children}</button>
    {open && createPortal(<div ref={box} id={id} role="tooltip" className={`${internalThemeClassName} ${styles.tip}`}
      onPointerEnter={show} onPointerLeave={hideSoon}>{content}</div>, document.body)}
  </>
}
