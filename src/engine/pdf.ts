import {
  getDocument, GlobalWorkerOptions, PasswordException, PasswordResponses,
  VerbosityLevel, type PDFDocumentLoadingTask, type PDFDocumentProxy, type PDFPageProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { textRuns } from './textGeometry'
import type { PageInfo, Rect, Size } from './types'

GlobalWorkerOptions.workerSrc = workerUrl

interface RenderOptions extends Size {
  rect?: Rect
  pixelRatio?: number
  signal?: AbortSignal
}

export interface SlideDeck {
  pageCount: number
  getPage(pageNumber: number): Promise<PageInfo>
  render(pageNumber: number, canvas: HTMLCanvasElement, options: RenderOptions): Promise<void>
  dispose(): Promise<void>
}

const messages = {
  password: 'Enter the password to open this PDF.',
  'incorrect-password': 'That password didn’t work. Please try again.',
  invalid: 'This file could not be read as a PDF. Try opening another copy.',
  empty: 'This PDF is empty. Choose a PDF with at least one page.',
  'too-large': 'This PDF is too large. Choose a file up to 256 MiB.',
  unsupported: 'This PDF couldn’t be displayed. Try exporting it as a standard PDF.',
}

export class PdfError extends Error {
  readonly code: keyof typeof messages

  constructor(code: keyof typeof messages) {
    super(messages[code])
    this.name = 'PdfError'
    this.code = code
  }
}

// File reads and shared PDF.js page requests have no per-consumer cancel API.
// Stop waiting promptly, while still observing any eventual rejection.
function waitFor<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

export async function openPdf(
  file: File,
  { password, signal }: { password?: string; signal?: AbortSignal } = {},
): Promise<SlideDeck> {
  signal?.throwIfAborted()
  if (!file.size) throw new PdfError('empty')
  if (file.size > 256 * 1024 * 1024) throw new PdfError('too-large')

  let task: PDFDocumentLoadingTask | undefined
  try {
    const data = new Uint8Array(await waitFor(file.arrayBuffer(), signal))
    signal?.throwIfAborted()
    const base = `${import.meta.env.BASE_URL}pdf-assets/`
    const assets = globalThis.document ? new URL(base, document.baseURI).href : base
    task = getDocument({
      data,
      ...(password !== undefined && { password }),
      cMapUrl: `${assets}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${assets}standard_fonts/`,
      wasmUrl: `${assets}wasm/`,
      iccUrl: `${assets}iccs/`,
      useSystemFonts: false,
      verbosity: VerbosityLevel.ERRORS,
      canvasMaxAreaInBytes: 64 * 1024 * 1024,
    })
    const doc = await waitFor(task.promise, signal)
    signal?.throwIfAborted()
    if (!doc.numPages) throw new PdfError('empty')
    return createDeck(doc, task)
  } catch (error) {
    await task?.destroy().catch(() => {})
    signal?.throwIfAborted()
    if (error instanceof PdfError) throw error
    if (error instanceof PasswordException) {
      throw new PdfError(error.code === PasswordResponses.INCORRECT_PASSWORD ? 'incorrect-password' : 'password')
    }
    throw new PdfError('invalid')
  }
}

function positive(value: number) {
  return Number.isFinite(value) && value > 0
}

function renderRegion(page: PDFPageProxy, canvas: HTMLCanvasElement, options: RenderOptions) {
  const viewport = page.getViewport({ scale: 1 })
  const { x, y, width, height } = options.rect ??
    { x: 0, y: 0, width: viewport.width, height: viewport.height }
  const ratio = options.pixelRatio ?? globalThis.devicePixelRatio ?? 1
  if (![width, height, options.width, options.height, ratio].every(positive) ||
      !Number.isFinite(x) || !Number.isFinite(y)) {
    throw new RangeError('Invalid PDF rendering dimensions.')
  }

  // Bound both long strips and total RGBA allocation (~64 MiB). Transform
  // directly into this bitmap, without rasterizing the rest of a zoomed page.
  const scale = Math.min(
    Math.min(options.width / width, options.height / height) * ratio,
    8192 / Math.max(width, height),
    Math.sqrt(16_000_000 / (width * height)),
  )
  if (!positive(scale)) throw new RangeError('Invalid PDF rendering scale.')
  const pixelsWide = Math.max(1, Math.round(width * scale))
  const pixelsHigh = Math.max(1, Math.round(height * scale))
  const sx = pixelsWide / width
  const sy = pixelsHigh / height
  const transform = [sx, 0, 0, sy, -x * sx, -y * sy]
  if (!transform.every(Number.isFinite)) throw new RangeError('Invalid PDF rendering transform.')
  // Shrink the height first when switching from portrait to landscape, so
  // the temporary intermediate bitmap stays within the same allocation cap.
  if (pixelsHigh < canvas.height) canvas.height = pixelsHigh
  if (canvas.width !== pixelsWide) canvas.width = pixelsWide
  if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh
  return page.render({
    canvas, viewport, transform,
    background: '#fff',
  })
}

const canvasOwners = new WeakMap<HTMLCanvasElement, AbortController>()

function createDeck(doc: PDFDocumentProxy, task: PDFDocumentLoadingTask): SlideDeck {
  const lifetime = new AbortController()
  const metadata = new Map<number, Promise<PageInfo>>()
  const rendered = new Set<PDFPageProxy>()
  let disposal: Promise<void> | undefined

  async function pageAt(pageNumber: number, signal: AbortSignal) {
    signal.throwIfAborted()
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > doc.numPages) {
      throw new RangeError('Page number is outside this PDF.')
    }
    // PDF.js already caches the page proxy and its in-flight request.
    return waitFor(doc.getPage(pageNumber), signal)
  }

  async function inspect(pageNumber: number): Promise<PageInfo> {
    const page = await pageAt(pageNumber, lifetime.signal)
    const viewport = page.getViewport({ scale: 1 })
    const { width, height } = viewport
    if (![width, height].every(positive)) throw new PdfError('unsupported')
    const content = await waitFor(page.getTextContent(), lifetime.signal)
    return { pageNumber, width, height, runs: textRuns(content, viewport) }
  }

  return {
    pageCount: doc.numPages,
    async getPage(pageNumber) {
      lifetime.signal.throwIfAborted()
      let result = metadata.get(pageNumber)
      if (result) metadata.delete(pageNumber)
      else {
        result = inspect(pageNumber).catch(error => {
          if (metadata.get(pageNumber) === result) metadata.delete(pageNumber)
          lifetime.signal.throwIfAborted()
          if (error instanceof RangeError) throw error
          throw new PdfError('unsupported')
        })
      }
      metadata.set(pageNumber, result)
      if (metadata.size > 64) metadata.delete(metadata.keys().next().value!)
      return result
    },
    async render(pageNumber, canvas, options) {
      const owner = new AbortController()
      const signal = AbortSignal.any([
        lifetime.signal, owner.signal, ...(options.signal ? [options.signal] : []),
      ])
      signal.throwIfAborted()
      canvasOwners.get(canvas)?.abort()
      canvasOwners.set(canvas, owner)
      try {
        const page = await pageAt(pageNumber, signal)
        signal.throwIfAborted()
        // Keep operator lists/images for nearby views. PDF.js defers cleanup
        // while another canvas is still rendering the evicted page.
        rendered.delete(page)
        rendered.add(page)
        if (rendered.size > 5) {
          const oldest = rendered.values().next().value!
          rendered.delete(oldest)
          oldest.cleanup()
        }
        const rendering = renderRegion(page, canvas, options)
        const cancel = () => rendering.cancel()
        signal.addEventListener('abort', cancel, { once: true })
        try {
          await rendering.promise
          signal.throwIfAborted()
        } finally {
          signal.removeEventListener('abort', cancel)
        }
      } catch (error) {
        signal.throwIfAborted()
        if (error instanceof RangeError) throw error
        throw new PdfError('unsupported')
      } finally {
        if (canvasOwners.get(canvas) === owner) canvasOwners.delete(canvas)
      }
    },
    dispose() {
      lifetime.abort()
      metadata.clear()
      rendered.clear()
      return disposal ??= task.destroy()
    },
  }
}
