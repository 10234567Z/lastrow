import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { LoaderCircle, X } from 'lucide-react'
import mark from '/icon.svg'

export function Brand({ onClick }: { onClick?: () => void }) {
  const content = <><img src={mark} alt="" width="40" height="40" />LastRow</>
  return onClick
    ? <button type="button" className="brand" onClick={onClick} title="Close PDF and return home" aria-label="LastRow: Close PDF and return home">{content}</button>
    : <span className="brand">{content}</span>
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return <span className="spinner" role="status"><LoaderCircle aria-hidden="true" size={23} />{label}</span>
}

interface ModalProps {
  title: string
  onClose: () => void
  children: ReactNode
  className?: string
}

// React's autoFocus runs while the dialog is hidden. Let showModal() focus
// the intended control when the dialog actually opens.
export function dialogFocus(control: HTMLElement | null) {
  if (control) control.autofocus = true
}

/** Native modal semantics keep focus, Escape and the backdrop consistent. */
export function Modal({ title, onClose, children, className = '' }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const element = ref.current!
    element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog
      className={`modal ${className}`} aria-labelledby={id} ref={ref}
      onCancel={event => { event.preventDefault(); onClose() }}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}
    >
      <div className="modal-inner">
        <div className="modal-heading">
          <h2 id={id}>{title}</h2>
          <button type="button" onClick={onClose} className="icon-button" aria-label="Close dialog">
            <X size={21} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function useViewport() {
  const measure = () => ({ width: Math.max(1, window.innerWidth), height: Math.max(1, window.innerHeight) })
  const [size, setSize] = useState(measure)
  useLayoutEffect(() => {
    const update = () => setSize(measure())
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  return size
}

export function useFullscreen(notify: (message: string) => void, leaveOnEsc?: () => void) {
  const [fullscreen, setFullscreen] = useState(Boolean(document.fullscreenElement))
  const windowedByUser = useRef(false)
  useEffect(() => {
    function changed() {
      const next = Boolean(document.fullscreenElement)
      setFullscreen(next)
      // Some browsers consume Escape themselves when leaving full screen.
      if (!next && !windowedByUser.current && !document.querySelector('dialog[open]')) leaveOnEsc?.()
    }
    setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [leaveOnEsc])
  async function toggleFullscreen() {
    // The browser can queue the entry event until after a fast second
    // toggle. Only a new user request should change the intended mode.
    windowedByUser.current = Boolean(document.fullscreenElement)
    try {
      if (windowedByUser.current) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      windowedByUser.current = false
      notify('Full screen is unavailable. You can keep using this tab.')
    }
  }
  return { fullscreen, toggleFullscreen }
}

export function useKeypress(handler: (key: string, event: KeyboardEvent) => void) {
  // Switch handlers with the visible slide. A passive effect can leave the
  // loading screen's handler in place for the first key after a PDF page loads.
  useLayoutEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing ||
          event.defaultPrevented || document.querySelector('dialog[open]')) return
      const target = event.target as HTMLElement
      if (target.closest('input, textarea, select, [contenteditable]')) return
      if ((event.key === ' ' || event.key === 'Enter') && target.closest('button, a')) return
      handler(event.key, event)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handler])
}

export function useBox() {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    if (!ref.current) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize({ width, height })
    })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return { ref, ...size }
}
