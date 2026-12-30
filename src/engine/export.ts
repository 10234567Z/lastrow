import { PDFDocument } from 'pdf-lib'
import type { SlideDeck } from './pdf'
import type { Frame, PageInfo } from './types'

interface ExportOptions {
  aspect: number
  framesFor: (page: PageInfo) => Frame[]
  signal?: AbortSignal
  onProgress?: (completed: number, total: number) => void
  title?: string
}

// pdf-lib retains encoded images and allocates a second buffer when saving.
const maxImageBytes = 96 * 1024 * 1024
const maxViews = 1000
const longEdge = 2400

// Metadata reads are shared by the deck. Cancel our wait without interrupting
// another consumer or disposing the source.
async function readPage(deck: SlideDeck, number: number, signal?: AbortSignal) {
  if (!signal) return deck.getPage(number)
  signal.throwIfAborted()
  const reading = deck.getPage(number)
  return new Promise<PageInfo>((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    reading.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

async function encode(canvas: HTMLCanvasElement, scratch?: OffscreenCanvas): Promise<Blob> {
  // Chromium can postpone HTMLCanvasElement.toBlob until idle for several
  // seconds per view. Reuse one offscreen surface to start encoding promptly.
  if (scratch) {
    if (scratch.width !== canvas.width) scratch.width = canvas.width
    if (scratch.height !== canvas.height) scratch.height = canvas.height
    const ctx = scratch.getContext('2d', { alpha: false })
    if (ctx) {
      ctx.drawImage(canvas, 0, 0)
      const jpeg = await scratch.convertToBlob({ type: 'image/jpeg', quality: .95 }).catch(() => null)
      if (jpeg?.type === 'image/jpeg' && jpeg.size) return jpeg
    }
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob?.type === 'image/jpeg' && blob.size) resolve(blob)
      else reject(new Error('The browser could not encode the slide image.'))
    }, 'image/jpeg', 0.95)
  })
}

export async function exportPresentation(
  deck: SlideDeck,
  { aspect, framesFor, signal, onProgress, title }: ExportOptions,
): Promise<Blob> {
  signal?.throwIfAborted()
  const total = deck.pageCount
  if (!Number.isSafeInteger(total) || total < 1) throw new Error('There are no slides to export.')
  if (total > maxViews) throw new Error(`Export supports up to ${maxViews} output pages.`)
  const width = longEdge * Math.min(aspect, 1)
  const height = longEdge * Math.min(1 / aspect, 1)
  if (!(width >= 1 && height >= 1)) throw new Error('Invalid presentation aspect ratio.')

  // Start empty so the original file, annotations, scripts and metadata stay out.
  const pdf = await PDFDocument.create({ updateMetadata: false })
  if (title) pdf.setTitle(title)
  const canvas = document.createElement('canvas')
  const scratch = typeof OffscreenCanvas !== 'undefined' && typeof OffscreenCanvas.prototype.convertToBlob === 'function'
    ? new OffscreenCanvas(1, 1) : undefined
  let bytes = 0
  try {
    for (let number = 1; number <= total; number++) {
      try {
        const source = await readPage(deck, number, signal)
        signal?.throwIfAborted()
        const frames = framesFor(source)
        const remainingOverviews = total - number + 1
        if (pdf.getPageCount() + remainingOverviews + frames.length > maxViews) {
          throw new Error(`Reduce close-ups to stay within ${maxViews} output pages.`)
        }

        for (const rect of [undefined, ...frames.map(frame => frame.rect)]) {
          signal?.throwIfAborted()
          await deck.render(number, canvas, {
            rect, width: Math.round(width), height: Math.round(height), pixelRatio: 1, signal,
          })
          signal?.throwIfAborted()
          const jpeg = await encode(canvas, scratch)
          signal?.throwIfAborted()
          bytes += jpeg.size
          if (bytes > maxImageBytes) {
            throw new Error('The export is too large. Try fewer close-ups or a smaller deck.')
          }
          const image = await pdf.embedJpg(await jpeg.arrayBuffer())
          signal?.throwIfAborted()
          const page = pdf.addPage([width / 2.5, height / 2.5])
          const size = image.scaleToFit(page.getWidth(), page.getHeight())
          page.drawImage(image, {
            ...size,
            x: (page.getWidth() - size.width) / 2,
            y: (page.getHeight() - size.height) / 2,
          })
        }
      } catch (error) {
        signal?.throwIfAborted()
        const detail = error instanceof Error ? error.message : 'Unable to render the slide.'
        throw new Error(`Could not export slide ${number}: ${detail}`)
      }
      onProgress?.(number, total)
    }
  } finally {
    canvas.width = canvas.height = 0
    if (scratch) scratch.width = scratch.height = 0
  }
  signal?.throwIfAborted()
  try {
    const data = await pdf.save()
    signal?.throwIfAborted()
    return new Blob([data.buffer as ArrayBuffer], { type: 'application/pdf' })
  } catch {
    signal?.throwIfAborted()
    throw new Error('Could not finish saving the PDF. Try fewer close-ups or a smaller deck.')
  }
}
