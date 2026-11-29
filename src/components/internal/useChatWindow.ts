'use client'

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'

type Size = { width: number; height: number }
const STORAGE_KEY = 'cr-assistant-size'
const PHONE = 650
const STEP = 32

/** The part of the window that isn't covered by a phone's keyboard. */
function visibleArea() {
  const view = window.visualViewport
  // Ignore pinch zoom, which also changes the visible area.
  if (!view || Math.abs(view.scale - 1) > .01) return { width: document.documentElement.clientWidth, height: window.innerHeight, bottom: 0 }
  return { width: document.documentElement.clientWidth, height: view.height, bottom: Math.max(0, window.innerHeight - view.height - view.offsetTop) }
}
function readSizes(): Record<string, Size> {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, Size>
    return Object.fromEntries(Object.entries(saved).filter(([, size]) => size?.width > 0 && size?.height > 0))
  } catch { return {} }
}

/** Opens at a quarter of the screen (on phones, full width and half the height). Any size after that is kept on this device. */
export default function useChatWindow(open: boolean) {
  const [area, setArea] = useState({ width: 0, height: 0, bottom: 0 })
  const [sizes, setSizes] = useState<Record<string, Size>>({})
  const drag = useRef<{ x: number; y: number } & Size | null>(null)
  useEffect(() => { setSizes(readSizes()) }, [])
  // Before paint, so the chat never shows at the wrong size first.
  useLayoutEffect(() => {
    if (!open) return
    const update = () => setArea(visibleArea())
    update()
    const view = window.visualViewport
    window.addEventListener('resize', update)
    view?.addEventListener('resize', update)
    view?.addEventListener('scroll', update)
    return () => {
      window.removeEventListener('resize', update)
      view?.removeEventListener('resize', update)
      view?.removeEventListener('scroll', update)
    }
  }, [open])

  const phone = area.width < PHONE
  const kind = phone ? 'phone' : 'desktop'
  const clamp = (value: number, low: number, high: number) => Math.max(Math.min(low, high), Math.min(value, high))
  const fit = (size: Size): Size => ({ width: clamp(size.width, 300, area.width), height: clamp(size.height, 240, area.height) })
  const size = fit(sizes[kind] ?? { width: phone ? area.width : area.width / 2, height: area.height / 2 })

  function save(next: Record<string, Size>) {
    setSizes(next)
    // Only the size is stored, never anything said in the chat.
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch { /* the size still applies until the page reloads */ }
  }
  const resize = (next: Size) => save({ ...sizes, [kind]: fit(next) })

  const style: CSSProperties = { ...size, right: Math.min(16, (area.width - size.width) / 2), bottom: area.bottom + Math.min(16, (area.height - size.height) / 2) }
  const grip = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0) return
      drag.current = { x: event.clientX, y: event.clientY, ...size }
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const from = drag.current
      if (from && (event.clientX !== from.x || event.clientY !== from.y)) resize({ width: from.width + from.x - event.clientX, height: from.height + from.y - event.clientY })
    },
    onLostPointerCapture() { drag.current = null },
    onDoubleClick() {
      const rest = { ...sizes }
      delete rest[kind]
      save(rest)
    },
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      const by = { ArrowLeft: [STEP, 0], ArrowRight: [-STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP] }[event.key]
      if (!by) return
      event.preventDefault()
      resize({ width: size.width + by[0], height: size.height + by[1] })
    },
  }
  return { style, grip }
}
