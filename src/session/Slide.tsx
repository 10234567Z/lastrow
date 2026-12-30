import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Spinner, useBox } from '../ui/Shared'
import type { SlideDeck } from '../engine/pdf'
import type { PageInfo, Rect, Size } from '../engine/types'
import { fit } from './model'
import './slide.css'

interface PaintProps extends Size {
  deck: SlideDeck
  number: number
  rect?: Rect
  kind: 'base' | 'detail' | 'thumbnail'
}

// Render out of sight. A resize or page change may interrupt PDF.js at any
// point; the previous bitmap can stay visible until a complete one is ready.
function Paint({ deck, number, width, height, rect, kind }: PaintProps) {
  const holder = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const { x, y, width: w, height: h } = rect ?? {}
  useLayoutEffect(() => {
    if (!width || !height) return
    const controller = new AbortController()
    const { signal } = controller
    const canvas = document.createElement('canvas')
    const target = holder.current!
    const draw = async () => {
      try {
        await deck.render(number, canvas, {
          width, height, signal,
          pixelRatio: kind === 'thumbnail' ? 1.5 : Math.max(1.3, window.devicePixelRatio),
          rect: x != null && y != null && w && h ? { x, y, width: w, height: h } : undefined,
        })
        if (signal.aborted) return
        const old = target.querySelector('canvas')
        if (old) old.width = old.height = 0
        target.replaceChildren(canvas)
        setReady(true)
        setFailed(false)
      } catch {
        if (!signal.aborted) setFailed(true)
      }
    }
    const timer = window.setTimeout(() => void draw(), kind === 'detail' ? 60 : 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [deck, number, width, height, x, y, w, h, kind, attempt])
  return (
    <>
      <div className={`paint paint-${kind}${ready ? ' painted' : ''}`} ref={holder} />
      {!ready && !failed && kind === 'base' && <div className="paint-loading"><Spinner label="Opening slide…" /></div>}
      {failed && kind === 'base' && <div className="paint-loading" role="alert">
        <AlertTriangle />This slide couldn’t be drawn.
        <button type="button" className="btn outline" onClick={event => {
          event.stopPropagation()
          setFailed(false)
          setAttempt(value => value + 1)
        }}>Retry</button>
      </div>}
    </>
  )
}

export function Thumbnail({ deck, number, rect }: Pick<PaintProps, 'deck' | 'number' | 'rect'>) {
  const ref = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const intersection = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: '145px' })
    intersection.observe(ref.current!)
    return () => intersection.disconnect()
  }, [])
  return (
    <span ref={ref} className="thumbnail" aria-hidden="true">
      {visible && <Paint deck={deck} number={number} width={162} height={106} rect={rect} kind="thumbnail" />}
    </span>
  )
}

interface SlideProps {
  deck: SlideDeck
  page: PageInfo
  rect?: Rect
  children?: ReactNode
}

export function Slide({ deck, page, rect, children }: SlideProps) {
  const box = useBox()
  const base = fit(page, box)
  const view = fit(rect ?? page, box)
  const scale = view.width / (rect?.width ?? page.width)
  const zoom = base.width > 0 ? scale * page.width / base.width : 1
  const transform = rect
    ? `translate(${-rect.x * scale}px, ${-rect.y * scale}px) scale(${zoom})`
    : 'translate(0px, 0px) scale(1)'
  return (
    <div className="slide-box" ref={box.ref}>
      {!!view.width && !!view.height && <div
        key={page.pageNumber}
        className="paper"
        data-page={page.pageNumber}
        style={view}
      >
        <div className="slide-image" style={{ ...base, transform }}>
          <Paint deck={deck} number={page.pageNumber} width={base.width} height={base.height} kind="base" />
        </div>
        {rect && <Paint
          key={`${rect.x}_${rect.y}_${rect.width}_${rect.height}`}
          deck={deck} number={page.pageNumber} width={view.width} height={view.height} rect={rect} kind="detail"
        />}
        {children}
      </div>}
    </div>
  )
}
