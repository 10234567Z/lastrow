import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Keyboard, Maximize, Minimize, RotateCcw, Scan, X,
} from 'lucide-react'
import type { SlideDeck } from '../engine/pdf'
import type { Size } from '../engine/types'
import { useFullscreen, useKeypress } from '../ui/Shared'
import { PhoneButton, type PhoneControl } from '../remote/Phone'
import { coversText, relativeRect } from './model'
import { Shortcuts } from './Review'
import type { ActiveSlide } from './Session'
import { Slide, Thumbnail } from './Slide'
import './presenter.css'

interface Props {
  active?: ActiveSlide
  size: Size
  deck: SlideDeck
  pending: ReactNode
  number: number
  ended: boolean
  phone: PhoneControl
  showPage: (page: number, view?: number) => void
  move: (direction: 1 | -1) => void
  exit: () => void
  notify: (message: string) => void
}

export function Presenter({ active, size, deck, number, pending, ended, phone, showPage, move, exit, notify }: Props) {
  const [visible, setVisible] = useState(true)
  const [help, setHelp] = useState(false)
  const { fullscreen, toggleFullscreen } = useFullscreen(notify, exit)
  const timer = useRef<number | undefined>(undefined)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const stage = useRef<HTMLElement>(null)
  const controls = useRef<HTMLElement>(null)
  const [dock, setDock] = useState('center')
  const view = active?.view ?? 0
  const frame = active?.plan.frames[view - 1]
  const last = number === deck.pageCount && view === active?.plan.frames.length

  // Keep controls under the user's pointer while clicking through the deck.
  // At other times prefer a clear part of the bottom edge for the toolbar.
  useLayoutEffect(() => {
    const nav = controls.current
    if (!nav || !active || nav.matches(':hover, :focus-within')) return
    const { width, height, y } = nav.getBoundingClientRect()
    const view = frame?.rect ?? { x: 0, y: 0, ...active.page }
    const space = size.width - width
    const clear = (x: number) => !coversText(active.plan.regions, view, size, { x, y, width, height })
    if (space < 40 || clear(space / 2)) setDock('center')
    else if (clear(space - 16)) setDock('right')
    else if (clear(16)) setDock('left')
    else setDock('center')
  }, [active?.plan, frame, ended, size])

  function reveal(duration = 2600) {
    clearTimeout(timer.current)
    setVisible(true)
    timer.current = window.setTimeout(() => setVisible(false), duration)
  }
  useEffect(() => {
    reveal(1600)
    return () => clearTimeout(timer.current)
  }, [number, view, ended])
  useKeypress((key, event) => {
    if (key === 'Escape') { exit(); return }
    if (key === '?' || key === 'h') { setHelp(true); return }
    if (event.repeat && (key === ' ' || key === 'Enter' || key === 'f' || key === 'F')) return
    switch (key) {
      case 'f': case 'F': void toggleFullscreen(); break
      case 'ArrowRight':
      case ' ':
      case 'PageDown':
      case 'Enter': event.preventDefault(); move(1); break
      case 'ArrowLeft': case 'PageUp': case 'Backspace': event.preventDefault(); move(-1); break
      case 'ArrowDown': event.preventDefault(); showPage(number + 1); break
      case 'ArrowUp': event.preventDefault(); showPage(number - 1); break
      case 'Home': showPage(1); break
      case 'End': showPage(deck.pageCount, -1); break
      case 'o': case 'O': showPage(number); break
      default: return
    }
    if (event.target instanceof HTMLButtonElement) stage.current?.focus({ preventScroll: true })
  })
  if (ended) return (
    <main className="presenter presentation-end">
      <h1>That’s the last slide.</h1>
      <div>
        <button type="button" className="btn outline" onClick={() => move(-1)}><ArrowLeft size={18} />Back</button>
        <button type="button" className="btn outline" onClick={() => showPage(1)}><RotateCcw size={17} />Start over</button>
        <button type="button" className="btn light" onClick={exit}>Exit presentation</button>
      </div>
    </main>
  )
  const description = `Slide ${number} of ${deck.pageCount}` +
    (frame ? `, close-up ${view} of ${active?.plan.frames.length}` : ', full slide')
  return (
    <main className={`presenter${visible ? '' : ' quiet'}`} aria-label="Presentation" ref={stage} tabIndex={-1}
      onPointerMove={e => { if (e.pointerType !== 'touch') reveal() }}>
      <div className="presentation-area"
        onPointerDown={event => {
          if (event.isPrimary && event.button === 0 && !(event.target as Element).closest('button')) {
            pointer.current = { x: event.clientX, y: event.clientY }
          }
        }}
        onPointerCancel={() => { pointer.current = null }}
        onPointerUp={event => {
          if (!pointer.current || !event.isPrimary) return
          const dx = event.clientX - pointer.current.x
          const dy = event.clientY - pointer.current.y
          pointer.current = null
          if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy)) move(dx > 0 ? -1 : 1)
          else if (Math.hypot(dx, dy) < 12) {
            if (event.pointerType === 'touch' && !visible) reveal()
            else if (event.clientX < window.innerWidth * .18) move(-1)
            else move(1)
          }
        }}>
        {active ? <Slide page={active.page} deck={deck} rect={frame?.rect} /> : pending}
      </div>
      <span className="sr-only" role="status">{description}</span>
      {active && frame && <button type="button" className="locator presenter-hud" onClick={() => showPage(number)}
        title="Back to full slide" aria-label="Back to full slide"
        style={{ aspectRatio: `${active.page.width} / ${active.page.height}`, width: `min(13vw, ${16 * active.page.width / active.page.height}vh)` }}>
        <Thumbnail deck={deck} number={number} />
        <span className="locator-border" style={relativeRect(frame.rect, active.page)} />
      </button>}
      <nav className="presentation-controls presenter-hud" ref={controls} data-dock={dock} aria-label="Presentation controls"
        onClickCapture={event => {
          // Return pointer users to the slide before a dialog remembers focus.
          // Keyboard activation (detail 0) keeps native button behavior.
          if (event.detail > 0) stage.current?.focus({ preventScroll: true })
        }}
        onPointerEnter={() => clearTimeout(timer.current)} onPointerLeave={() => reveal()}>
        <button type="button" className="icon-button" aria-label="Previous view" title="Previous view (←)" onClick={() => move(-1)}
          disabled={number === 1 && view === 0}><ChevronLeft /></button>
        <div className="view-count">
          <b>{number} / {deck.pageCount}</b>
          {active && active.plan.frames.length > 0 && <small>{frame ? `Zoom ${view}/${active.plan.frames.length}` : 'Full slide'}</small>}
        </div>
        <button type="button" className="icon-button" aria-label="Next view" title={last ? 'Finish' : 'Next view (→)'} onClick={() => move(1)}>
          {last ? <ArrowRight size={20} /> : <ChevronRight />}
        </button>
        <i />
        {frame && <button type="button" className="icon-button" title="Full slide (O)" aria-label="Full slide" onClick={() => showPage(number)}><Scan size={19} /></button>}
        <PhoneButton phone={phone} />
        {document.fullscreenEnabled && <button type="button" className="icon-button" title="Toggle full screen (F)" aria-label="Toggle full screen" onClick={() => void toggleFullscreen()}>
          {fullscreen ? <Minimize size={19} /> : <Maximize size={19} />}
        </button>}
        <button type="button" className="icon-button help-key" title="Shortcuts (?)" aria-label="Keyboard shortcuts" onClick={() => setHelp(true)}><Keyboard size={20} /></button>
        <i />
        <button type="button" className="btn end-key" onClick={exit} aria-label="Exit presentation" title="Exit presentation (Esc)">
          <X size={18} /><span className="desktop-only">Exit</span>
        </button>
      </nav>
      {help && <Shortcuts close={() => setHelp(false)} />}
    </main>
  )
}
