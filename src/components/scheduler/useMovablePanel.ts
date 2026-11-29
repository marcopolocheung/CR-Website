'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'

type Position = { left: number; top: number }
const GAP = 8
const STEP = 32

/** Keeps a floating panel in the window and below the sticky header. Until it's moved, CSS decides where it opens. */
export default function useMovablePanel(panel: RefObject<HTMLElement | null>, open: boolean) {
  const [position, setPosition] = useState<Position | null>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null)

  const place = useCallback((left: number, top: number) => {
    const element = panel.current
    if (!element) return
    const header = parseFloat(getComputedStyle(element).getPropertyValue('--internal-banner-height')) || 0
    const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high))
    const next = {
      left: clamp(left, GAP, document.documentElement.clientWidth - element.offsetWidth - GAP),
      top: clamp(top, header + GAP, window.innerHeight - element.offsetHeight - GAP),
    }
    setPosition(current => current?.left === next.left && current.top === next.top ? current : next)
  }, [panel])

  // A smaller window or a taller panel must not push a moved panel out of reach.
  const moved = position !== null
  useEffect(() => {
    const element = panel.current
    if (!open || !moved || !element) return
    const refit = () => { const box = element.getBoundingClientRect(); if (box.width) place(box.left, box.top) }
    refit()
    const observer = new ResizeObserver(refit)
    observer.observe(element)
    window.addEventListener('resize', refit)
    return () => { observer.disconnect(); window.removeEventListener('resize', refit) }
  }, [panel, open, moved, place])

  const style: CSSProperties | undefined = position ? { ...position, right: 'auto', bottom: 'auto' } : undefined
  const grip = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      const box = panel.current?.getBoundingClientRect()
      if (event.button !== 0 || !box) return
      drag.current = { x: event.clientX, y: event.clientY, left: box.left, top: box.top }
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const from = drag.current
      if (from && (event.clientX !== from.x || event.clientY !== from.y)) place(from.left + event.clientX - from.x, from.top + event.clientY - from.y)
    },
    onLostPointerCapture() { drag.current = null },
    onDoubleClick() { setPosition(null) },
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      const by = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[event.key]
      const box = panel.current?.getBoundingClientRect()
      if (!by || !box) return
      event.preventDefault()
      place(box.left + by[0], box.top + by[1])
    },
  }
  return { style, grip }
}
