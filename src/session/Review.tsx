import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ALargeSmall, ChevronLeft, ChevronRight, Download, Eye, EyeOff, GalleryVerticalEnd,
  Keyboard, PanelLeft, Play, Plus, RotateCcw, Scan, Trash2, X,
} from 'lucide-react'
import { Brand, Modal, useBox, useKeypress } from '../ui/Shared'
import type { SlideDeck } from '../engine/pdf'
import type { PagePlan, Rect } from '../engine/types'
import { frameFromRect } from '../engine/framing'
import { type PhoneControl, PhoneButton } from '../remote/Phone'
import { Draw } from './Draw'
import { guideBadges, relativeRect } from './model'
import { Slide, Thumbnail } from './Slide'
import type { ActiveSlide } from './Session'
import './review.css'

interface ReviewProps {
  deck: SlideDeck
  filename: string
  number: number
  phone: PhoneControl
  choice: number
  aspect: number
  active?: ActiveSlide
  pending: ReactNode
  onClose: () => void
  onSave: () => void
  onPresent: () => void
  onSize: () => void
  showPage: (number: number, view?: number) => void
  move: (direction: 1 | -1) => void
  custom: boolean
  edit: (frames: Rect[] | null, view?: number) => void
  notify: (text: string) => void
}

function SlideList({ deck, number, select }: { deck: SlideDeck; number: number; select: (n: number) => void }) {
  // Limit both DOM overhead and canvas memory, including for long books.
  const height = 112
  const list = useRef<HTMLDivElement>(null)
  const [scroll, setScroll] = useState((number - 1) * height)
  const start = Math.max(0, Math.floor(scroll / height) - 4)
  const count = Math.min(deck.pageCount - start, Math.ceil(window.innerHeight / height) + 8)
  useEffect(() => {
    const element = list.current!
    const top = (number - 1) * height
    if (element.scrollTop > top) element.scrollTop = top
    if (element.scrollTop + element.clientHeight < top + height) element.scrollTop = top + height - element.clientHeight
    setScroll(element.scrollTop)
  }, [number])
  return (
    <div className="slide-list" ref={list} onScroll={e => setScroll(e.currentTarget.scrollTop)}>
      <div style={{ height: deck.pageCount * height, position: 'relative' }}>
        {Array.from({ length: count }, (_, index) => start + index + 1).map(n => (
          <button className="slide-thumb" type="button" key={n} style={{ top: (n - 1) * height, height }}
            aria-label={`Go to slide ${n}`} aria-current={n === number ? 'page' : undefined} onClick={() => select(n)}>
            <Thumbnail deck={deck} number={n} />
            <span>{n}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function sizeMessage(plan: PagePlan) {
  const n = plan.small.length
  if (!plan.regions.length) return 'No selectable text found. Draw a close-up around any detail.'
  if (!n) return 'All detected text meets the chosen size.'
  if (!plan.remaining.length) return `All ${n === 1 ? 'small text' : `${n} small text areas`} enlarged to the chosen size.`
  if (!plan.covered.length) return `${n === 1 ? 'One text area is' : `${n} text areas are`} below the chosen size.`
  return `${plan.covered.length} of ${n} small text areas reach the chosen size.`
}

function Guides({ active, focus }: { active: ActiveSlide; focus: (index: number) => void }) {
  const box = useBox()
  const { page, plan } = active
  const badges = guideBadges(plan.frames.map(frame => frame.rect), page, box, box.width < 540 ? 20 : 24, plan.regions)
  return (
    <div className="frame-guides" ref={box.ref}>
      {plan.frames.map((frame, i) => (
        <button type="button" className="frame-guide" key={i} aria-label={`Preview close-up ${i + 1}`}
          style={relativeRect(frame.rect, page)} onClick={() => focus(i + 1)}>
          <span style={badges[i]}>{i + 1}</span>
        </button>
      ))}
    </div>
  )
}

export function Shortcuts({ close }: { close: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={close}>
      <dl className="shortcuts">
        {[
          ['Next view', '→ / Space'], ['Previous view', '←'], ['Next or previous slide', '↓ / ↑'],
          ['Full slide', 'O'], ['Start presenting', 'P'], ['Toggle full screen while presenting', 'F'],
          ['Exit presentation or close-up', 'Esc'], ['Draw a close-up in the editor', 'D'],
          ['Show shortcuts', '?'],
        ].map(([label, key]) => <div key={label}><dt>{label}</dt><dd><kbd>{key}</kbd></dd></div>)}
      </dl>
    </Modal>
  )
}

export function Review(props: ReviewProps) {
  const {
    deck, filename, choice, phone, active, number, aspect, pending, onPresent, onSave,
    onClose, onSize, showPage, move, custom, edit, notify,
  } = props
  const [drawing, setDrawing] = useState(false)
  const [sidebar, setSidebar] = useState(() => innerWidth >= 1060)
  const [shortcuts, setShortcuts] = useState(false)
  const [guides, setGuides] = useState(true)
  const [showText, setShowText] = useState(false)
  const [jump, setJump] = useState<string | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const plan = active?.plan
  const view = active?.view ?? 0
  const current = plan?.frames[view - 1]
  const rects = plan?.frames.map(f => f.rect) ?? []

  useEffect(() => {
    // The docked slide list becomes a full-screen overlay on narrow screens.
    const layout = matchMedia('(min-width: 1060px)')
    const changed = () => setSidebar(layout.matches)
    layout.addEventListener('change', changed)
    return () => layout.removeEventListener('change', changed)
  }, [])

  function slide(n: number) {
    showPage(n)
    setDrawing(false)
    if (innerWidth < 1060) setSidebar(false)
  }
  function focus(index: number) {
    setDrawing(false)
    body.current?.scrollTo(0, 0)
    showPage(number, index)
  }
  function focusStage() {
    body.current?.scrollTo(0, 0)
    stage.current?.focus({ preventScroll: true })
  }
  function remove(index: number) {
    setDrawing(false)
    edit(rects.filter((_, i) => i !== index))
    // React can reuse this button for the next view. Move focus before
    // another Space or Enter can accidentally remove that view as well.
    focusStage()
  }
  function beginDraw() {
    if (!active) return
    focus(0)
    setShowText(false)
    setDrawing(true)
  }
  function add(rect: Rect) {
    if (!active) return
    const frame = frameFromRect(active.page, rect, aspect)
    if (frame.zoom < 1.02 || frame.zoom > 25) {
      notify(frame.zoom < 1.02 ? 'Choose a smaller area to zoom in.' : 'Draw a slightly larger area.')
      return
    }
    setDrawing(false)
    setGuides(true)
    edit([...rects, frame.rect], 0)
    notify(`Close-up ${rects.length + 1} added`)
  }
  function commitJump() {
    if (jump && /^\d+$/.test(jump)) slide(Math.max(1, Math.min(deck.pageCount, Number(jump))))
    setJump(null)
  }
  useKeypress((key, event) => {
    if (drawing) return
    switch (key) {
      case 'ArrowRight':
      case ' ': event.preventDefault(); move(1); break
      case 'ArrowLeft': event.preventDefault(); move(-1); break
      case 'ArrowUp': event.preventDefault(); slide(number - 1); break
      case 'ArrowDown': event.preventDefault(); slide(number + 1); break
      case 'Home': event.preventDefault(); slide(1); break
      case 'End': event.preventDefault(); slide(deck.pageCount); break
      case 'Escape':
        if (sidebar && innerWidth < 1060) { setSidebar(false); return }
        focus(0)
        break
      case 'o': case 'O': focus(0); break
      case 'd': case 'D': beginDraw(); return
      case 'p': case 'P': if (!event.repeat) onPresent(); return
      case '?': setShortcuts(true); return
      default: return
    }
    if (event.target instanceof HTMLButtonElement) focusStage()
  })

  return (
    <div className="review">
      <header className="review-header">
        <Brand onClick={onClose} />
        <span className="doc-title" title={filename}>{filename}</span>
        <button type="button" className="icon-button close-document" onClick={onClose} aria-label="Close PDF" title="Close PDF">
          <X size={17} />
        </button>
        <div className="review-actions">
          <PhoneButton phone={phone} />
          <button type="button" className="btn outline" onClick={onSave} title="Save PDF" aria-label="Save PDF">
            <Download size={18} /><span className="desktop-only">Save PDF</span>
          </button>
          <button type="button" className="btn primary" onClick={onPresent} disabled={!active} title="Present from this slide (P)">
            <Play size={16} fill="currentColor" />Present
          </button>
        </div>
      </header>
      <div className="review-body" ref={body}>
        {sidebar && <>
          <button type="button" className="sidebar-dismiss" aria-label="Close slides panel" onClick={() => setSidebar(false)} />
          <aside className="slides-pane" aria-label="Slides">
            <div className="panel-title"><h2>Slides</h2>
              <button type="button" className="icon-button" aria-label="Hide slide list" onClick={() => setSidebar(false)}><PanelLeft size={18} /></button>
            </div>
            <SlideList deck={deck} number={number} select={slide} />
          </aside>
        </>}
        <main className="workspace">
          <h1 className="sr-only">Review slides and close-ups</h1>
          <div className="slide-nav">
            {!sidebar && <button type="button" className="icon-button" onClick={() => setSidebar(true)} title="Show slide list" aria-label="Show slide list">
              <GalleryVerticalEnd size={19} />
            </button>}
            <button type="button" className="icon-button" aria-label="Previous slide" disabled={number <= 1} onClick={() => slide(number - 1)}>
              <ChevronLeft size={20} />
            </button>
            <label className="page-number">
              <span className="desktop-only">Slide</span>
              <input type="text" aria-label="Slide number" inputMode="numeric" value={jump ?? number}
                style={{ width: `${String(deck.pageCount).length + 2.3}ch` }}
                onChange={event => setJump(event.target.value)} onFocus={event => event.target.select()}
                onBlur={commitJump} onKeyDown={event => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                  if (event.key === 'Escape') { event.currentTarget.value = String(number); setJump(null) }
                }}
              /> of {deck.pageCount}
            </label>
            <button type="button" className="icon-button" aria-label="Next slide" disabled={number >= deck.pageCount} onClick={() => slide(number + 1)}>
              <ChevronRight size={20} />
            </button>
            <div className="spacer" />
            {current ? <button type="button" className="btn tool" onClick={() => focus(0)}><Scan size={17} />Full slide</button> :
              <button type="button" className="btn tool" aria-pressed={guides} disabled={drawing} onClick={() => setGuides(!guides)}>
                {guides ? <Eye size={18} /> : <EyeOff size={18} />}Guides
              </button>}
            <button type="button" className="icon-button shortcut-key" onClick={() => setShortcuts(true)} title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts">
              <Keyboard size={20} />
            </button>
          </div>
          <div className="slide-stage" ref={stage} tabIndex={-1} role="group" aria-label={`Slide ${number} of ${deck.pageCount}`}>
            {active && plan ? (
              <Slide deck={deck} page={active.page} rect={current?.rect}>
                {drawing ? <Draw page={active.page} aspect={aspect} add={add} cancel={() => setDrawing(false)} /> :
                  !current && <>
                    {showText && <div aria-hidden="true" className="size-marks">
                      {plan.covered.map((run, i) => <i key={`c${i}`} style={relativeRect(run, active.page)} />)}
                      {plan.remaining.map((run, i) => <i key={`r${i}`} className="below" style={relativeRect(run, active.page)} />)}
                    </div>}
                    {guides && !showText && plan.frames.length > 0 && <Guides active={active} focus={focus} />}
                  </>}
              </Slide>
            ) : pending}
          </div>
          <div className="stage-caption" aria-live="polite">
            {drawing ? <><span>Drag a box or tap a spot.<span className="desktop-only"> Or use arrows, + / − and Enter.</span></span>
              <button type="button" className="btn outline" onClick={() => setDrawing(false)}>Cancel</button></>
              : current ? <><span>Close-up {view} of {rects.length} · {current.zoom.toFixed(1)}×</span>
                <button type="button" className="btn outline" onClick={() => focus(0)}>Back to full slide</button></>
                : showText ? <><span><i className="mark-key" /> Enlarged</span><span><i className="mark-key below" /> Still small</span></>
                : plan && <span>{guides && rects.length ? 'Choose a numbered box to preview it.' :
                  rects.length ? 'Use the close-up list to preview each view.' : 'You can draw a close-up on any slide.'}</span>}
          </div>
        </main>
        <aside className="closeups-pane" aria-label="Close-up controls">
          <button type="button" className="reading-size" onClick={onSize}>
            <ALargeSmall size={24} /><span>Reading size</span><b>Line {choice + 1}</b><ChevronRight size={16} />
          </button>
          <div className="panel-title">
            <h2>Close-ups</h2>
            {custom && <button type="button" className="reset-slide" onClick={() => { setDrawing(false); edit(null) }}><RotateCcw size={14} />Reset slide</button>}
          </div>
          {plan && <>
            <div className="view-list">
              {[undefined, ...plan.frames].map((frame, i) => (
                <div key={i} className={`view-row${view === i ? ' selected' : ''}`}>
                  <button type="button" className="view-item" aria-pressed={view === i} onClick={() => focus(i)}>
                    <Thumbnail key={`${number}/${i}`} number={number} rect={frame?.rect} deck={deck} />
                    <span>{!frame ? 'Full slide' : `Close-up ${i}`}
                      {frame && <small>{frame.zoom.toFixed(1)}×</small>}
                    </span>
                  </button>
                  {frame && <button type="button" className="icon-button remove" title={`Remove close-up ${i}`} aria-label={`Remove close-up ${i}`}
                    onClick={() => remove(i - 1)}>
                    <Trash2 size={16} />
                  </button>}
                </div>
              ))}
            </div>
            <button type="button" className="btn draw-button" onClick={() => drawing ? setDrawing(false) : beginDraw()}>
              {drawing ? <><X size={18} />Cancel drawing</> : <><Plus size={18} />Draw close-up</>}
            </button>
            <div className="size-info" aria-live="polite">
              <p>{sizeMessage(plan)}</p>
              {plan.small.length > 0 && <button type="button" className="reset-slide" aria-pressed={showText} onClick={() => {
                focus(0)
                setShowText(!showText)
              }}>{showText ? 'Hide small text' : 'Show small text'}</button>}
              {custom && <small>Custom views stay in place when you change the reading size.</small>}
            </div>
          </>}
        </aside>
      </div>
      {shortcuts && <Shortcuts close={() => setShortcuts(false)} />}
    </div>
  )
}
