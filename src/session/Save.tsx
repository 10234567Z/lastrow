import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { Modal } from '../ui/Shared'
import { planFor, type Edits } from './model'
import type { SlideDeck } from '../engine/pdf'
import type { PlanOptions } from '../engine/types'

interface SaveProps {
  filename: string
  deck: SlideDeck
  options: PlanOptions
  edits: Edits
  close: () => void
}

export function Save({ filename, deck, options, edits, close }: SaveProps) {
  const [done, setDone] = useState<number | null>(null)
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  const name = filename.replace(/\.pdf$/i, '') + ' - LastRow.pdf'

  useEffect(() => () => { request.current?.abort() }, [])
  useEffect(() => {
    if (!url) return
    return () => { window.setTimeout(() => URL.revokeObjectURL(url), 30_000) }
  }, [url])

  async function save() {
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    setError('')
    setDone(0)
    try {
      const { exportPresentation } = await import('../engine/export')
      const blob = await exportPresentation(deck, {
        aspect: options.aspect, signal,
        framesFor: page => planFor(page, options, edits).frames,
        onProgress: completed => setDone(completed),
      })
      if (signal.aborted) return
      const href = URL.createObjectURL(blob)
      setUrl(href)
      const link = document.createElement('a')
      link.download = name
      link.href = href
      document.body.appendChild(link)
      link.click()
      link.remove()
    } catch (reason) {
      if (signal.aborted) return
      setError(reason instanceof Error ? reason.message : 'Could not create the PDF. Please try again.')
      setDone(null)
    }
  }

  return (
    <Modal title={url ? 'Your PDF is ready' : 'Save a presentation PDF'} onClose={close}>
      {url ? <>
        <p className="filename">{name}</p>
        <p>If the download didn’t start, use the link below.</p>
        <div className="modal-actions">
          <a className="btn outline" download={name} href={url}><Download size={17} />Download again</a>
          <button className="btn primary" type="button" onClick={close}>Done</button>
        </div>
      </> : done === null ? <>
        <p>Each slide is followed by its close-ups. You can present this copy in any PDF viewer.</p>
        <p className="save-note">Pages are saved as images. Keep your original for searchable text and links.</p>
        {error && <p role="alert" className="form-error">{error}</p>}
        <div className="modal-actions">
          <button className="btn" type="button" onClick={close}>Cancel</button>
          <button className="btn primary" type="button" onClick={() => void save()}><Download size={17} />Create PDF</button>
        </div>
      </> : <>
        <p role="status">{done === deck.pageCount ? 'Finishing the PDF…' : `Preparing slide ${done + 1} of ${deck.pageCount}…`}</p>
        <progress value={done} max={deck.pageCount} aria-label="Slides saved" />
        <div className="modal-actions"><button className="btn outline" type="button" onClick={close}>Cancel</button></div>
      </>}
    </Modal>
  )
}
