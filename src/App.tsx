import { useEffect, useRef, useState } from 'react'
import { FileUp } from 'lucide-react'
import type { SlideDeck } from './engine/pdf'
import { Home, lessonUrl } from './home/Home'
import { dialogFocus, Modal, Spinner } from './ui/Shared'

interface OpenDocument {
  deck: SlideDeck
  name: string
  Session: typeof import('./session/Session').default
}

type Opening =
  | { type: 'busy'; lesson: boolean }
  | { type: 'password'; file: File; incorrect: boolean }
  | { type: 'error'; message: string }

export default function App() {
  const [opened, setOpened] = useState<OpenDocument>()
  const [opening, setOpening] = useState<Opening>()
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => { request.current?.abort() }, [])
  useEffect(() => () => { void opened?.deck.dispose() }, [opened])

  function cancel() {
    request.current?.abort()
    request.current = null
    setOpening(undefined)
  }

  async function open(source: File | 'lesson', password?: string) {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    let file = source === 'lesson' ? undefined : source
    if (file && !/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      setOpening({ type: 'error', message: 'Choose a PDF file. For PowerPoint or Google Slides, save the slides as a PDF first.' })
      return
    }
    setOpening({ type: 'busy', lesson: !file })
    try {
      // Only the published exercise can be opened by link. Give it the same
      // PDF reader, size check and framing path as a locally selected file.
      if (!file) {
        const response = await fetch(lessonUrl, { mode: 'same-origin', redirect: 'error', signal })
        if (!response.ok) throw new Error('Lesson unavailable')
        file = new File([await response.blob()], 'shortest-paths.pdf', { type: 'application/pdf' })
      }
      // Resolve both imports before switching screens. Suspending the document
      // owner during mount can run its cleanup while the deck is still in use.
      const [{ openPdf }, { default: Session }] = await Promise.all([import('./engine/pdf'), import('./session/Session')])
      const deck = await openPdf(file, { password, signal })
      if (signal.aborted) { await deck.dispose(); return }
      setOpening(undefined)
      setOpened({ deck, name: file.name, Session })
    } catch (error) {
      if (signal.aborted) return
      if (!file) {
        setOpening({ type: 'error', message: 'The lesson needs an internet connection. You can still open a PDF from this device.' })
        return
      }
      const code = error instanceof Error && 'code' in error ? error.code : undefined
      if (code === 'password' || code === 'incorrect-password') {
        setOpening({ type: 'password', file, incorrect: code === 'incorrect-password' })
      } else {
        const message = error instanceof Error && error.name === 'PdfError'
          ? error.message : 'Couldn’t start the PDF reader. Check your connection, reload and try again.'
        setOpening({ type: 'error', message })
      }
    }
  }

  useEffect(() => {
    function over(event: DragEvent) {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      const allowed = !opened && !opening && !document.querySelector('dialog[open]')
      event.dataTransfer.dropEffect = allowed ? 'copy' : 'none'
      if (allowed) setDragging(true)
    }
    function leave(event: DragEvent) {
      if (!event.relatedTarget) setDragging(false)
    }
    function drop(event: DragEvent) {
      event.preventDefault()
      setDragging(false)
      if (opened || opening || document.querySelector('dialog[open]')) return
      const files = event.dataTransfer?.files
      if (files?.length === 1) void open(files[0])
      else if (files?.length) setOpening({ type: 'error', message: 'Open one PDF at a time.' })
    }
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [opened, opening])

  if (opened) {
    return <opened.Session deck={opened.deck} filename={opened.name} onClose={() => setOpened(undefined)} />
  }

  return (
    <>
      <input
        hidden type="file" accept="application/pdf,.pdf" ref={input} aria-label="Choose PDF file"
        onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void open(file)
        }}
      />
      <Home onOpen={() => input.current?.click()} onLesson={() => { if (!opening) void open('lesson') }} />
      {dragging && <div className="drop-screen"><div><FileUp size={48} />Drop your PDF to open it</div></div>}
      {opening?.type === 'busy' && <Modal title="Opening PDF" onClose={cancel}>
        <Spinner label={opening.lesson ? 'Opening the shortest paths lesson…' : 'Reading slides on this device…'} />
        <div className="modal-actions"><button type="button" className="btn outline" onClick={cancel}>Cancel</button></div>
      </Modal>}
      {opening?.type === 'password' && <Modal title="This PDF needs a password" onClose={cancel}>
        <form onSubmit={event => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          void open(opening.file, String(form.get('password')))
        }}>
          <p className="filename">{opening.file.name}</p>
          <label>Password
            <input type="password" autoComplete="off" name="password" required ref={dialogFocus} />
          </label>
          {opening.incorrect && <p role="alert" className="form-error">That password didn’t work. Try again.</p>}
          <button type="submit" className="btn primary">Open PDF</button>
        </form>
      </Modal>}
      {opening?.type === 'error' && <Modal title="Couldn’t open this file" onClose={cancel}>
        <p role="alert">{opening.message}</p>
        <div className="modal-actions">
          <button type="button" className="btn primary" onClick={() => { cancel(); input.current?.click() }}>Choose another PDF</button>
        </div>
      </Modal>}
    </>
  )
}
