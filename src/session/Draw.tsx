import { useEffect, useRef, useState, type MouseEvent } from 'react'
import type { Rect, Size } from '../engine/types'
import { frameFromRect } from '../engine/framing'
import { useKeypress } from '../ui/Shared'
import { relativeRect } from './model'

interface DrawProps {
  page: Size
  aspect: number
  add: (selection: Rect) => void
  cancel: () => void
}

type Point = { x: number; y: number }

function selection(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }
}

export function Draw({ page, aspect, add, cancel }: DrawProps) {
  const start = useRef<(Point & { id: number }) | null>(null)
  const tap = useRef<Point | null>(null)
  const overlay = useRef<HTMLDivElement>(null)
  useEffect(() => { overlay.current?.focus({ preventScroll: true }) }, [])
  function at(center: Point, zoom: number) {
    const height = Math.max(page.height, page.width / aspect) / zoom
    const w = Math.min(page.width, height * aspect)
    const h = Math.min(page.height, height)
    return {
      x: Math.max(0, Math.min(center.x - w / 2, page.width - w)),
      y: Math.max(0, Math.min(center.y - h / 2, page.height - h)),
      width: w, height: h,
    }
  }
  const [draft, setDraft] = useState(() => at({ x: page.width / 2, y: page.height / 2 }, 2.5))
  const frame = frameFromRect(page, draft, aspect)
  function point(event: MouseEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    const ratio = (v: number) => Math.min(1, Math.max(0, v))
    return {
      x: ratio((event.clientX - bounds.left) / bounds.width) * page.width,
      y: ratio((event.clientY - bounds.top) / bounds.height) * page.height,
    }
  }
  useKeypress((key, event) => {
    if (key === 'Escape') return cancel()
    if (key === 'Enter') return add(draft)
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '=', '+', '-'].includes(key)) return
    event.preventDefault()
    const { x, y, width, height } = frame.rect
    const dx = key === 'ArrowRight' ? .1 : key === 'ArrowLeft' ? -.1 : 0
    const dy = key === 'ArrowDown' ? .1 : key === 'ArrowUp' ? -.1 : 0
    const dz = key === '+' || key === '=' ? 1.16 : key === '-' ? 1 / 1.16 : 1
    setDraft(at({ x: x + width * (.5 + dx), y: y + height * (.5 + dy) }, Math.min(16, Math.max(1.1, frame.zoom * dz))))
  })
  return (
    <div ref={overlay} tabIndex={-1} className="draw-overlay" role="group" aria-label="Draw a close-up"
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return
        tap.current = null
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = { ...point(event), id: event.pointerId }
      }}
      onPointerMove={event => {
        if (start.current?.id !== event.pointerId) return
        const box = selection(start.current, point(event))
        if (Math.max(box.width / page.width, box.height / page.height) > .04) setDraft(box)
      }}
      onPointerUp={event => {
        if (start.current?.id !== event.pointerId) return
        const here = point(event)
        const box = selection(start.current, here)
        start.current = null
        if (Math.max(box.width / page.width, box.height / page.height) > .04) add(box)
        else tap.current = here
      }}
      // Defer a tap so the click can't open the new guide. A rejected drag
      // also generates a click; leave the overlay ready for another try.
      onClick={() => { if (tap.current) add(at(tap.current, 2.5)) }}
      onPointerCancel={() => { start.current = null }}
    >
      <div className="drawing" style={relativeRect(frame.rect, page)} />
    </div>
  )
}
