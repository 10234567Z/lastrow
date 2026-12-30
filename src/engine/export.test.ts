import { createCanvas } from '@napi-rs/canvas'
import { PDFDocument } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { exportPresentation } from './export'
import type { SlideDeck } from './pdf'

const frames = [
  { rect: { x: 40, y: 20, width: 40, height: 20 }, zoom: 2 },
  { rect: { x: 0, y: 0, width: 40, height: 20 }, zoom: 2 },
]

function makeDeck(): SlideDeck {
  return {
    pageCount: 2,
    async getPage(pageNumber) {
      return { pageNumber, width: pageNumber === 1 ? 80 : 320, height: 80, runs: [] }
    },
    async render(number, canvas, { rect, width, height }) {
      const view = rect ?? await this.getPage(number)
      const scale = Math.min(width / view.width, height / view.height)
      canvas.width = view.width * scale
      canvas.height = view.height * scale
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = rect ? (rect.x ? 'red' : 'blue') : number === 1 ? 'lime' : 'yellow'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.lineWidth = 0.1 * canvas.height
      ctx.strokeRect(0, 0, canvas.width, canvas.height)
    },
    dispose: vi.fn(),
  }
}

beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => createCanvas(1, 1) })
})
afterEach(() => { vi.unstubAllGlobals() })

it('exports overviews and approved crops in order, centered with all four edges intact', async () => {
  const deck = makeDeck()
  const onProgress = vi.fn()
  const blob = await exportPresentation(deck, {
    aspect: 2, title: 'Talk', onProgress,
    framesFor: page => page.pageNumber === 1 ? frames : [],
  })
  expect(blob.type).toBe('application/pdf')
  expect(onProgress.mock.calls).toEqual([[1, 2], [2, 2]])
  expect(deck.dispose).not.toHaveBeenCalled()
  vi.unstubAllGlobals()

  const buffer = await blob.arrayBuffer()
  const pdf = await PDFDocument.load(buffer, { updateMetadata: false })
  expect(pdf.getTitle()).toBe('Talk')
  expect(pdf.getAuthor()).toBeUndefined()
  expect(pdf.getProducer()).toBeUndefined()
  const task = getDocument({ data: buffer })
  try {
    const result = await task.promise
    expect(result.numPages).toBe(4)
    const centers = [[0, 255, 0], [255, 0, 0], [0, 0, 255], [255, 255, 0]]
    for (const [index, center] of centers.entries()) {
      const page = await result.getPage(index + 1)
      const viewport = page.getViewport({ scale: 400 / page.view[2] })
      expect(viewport.height).toBeCloseTo(200)
      const canvas = createCanvas(400, 200)
      const ctx = canvas.getContext('2d')
      await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise
      const pixel = (x: number, y: number) =>
        Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3), c => Math.round(c / 255) * 255)
      expect(pixel(200, 100)).toEqual(center)
      const left = index === 0 ? 100 : 0
      const top = index === 3 ? 50 : 0
      const black = [0, 0, 0]
      expect(pixel(left + 2, 100)).toEqual(black)
      expect(pixel(397 - left, 100)).toEqual(black)
      expect(pixel(200, top + 2)).toEqual(black)
      expect(pixel(200, 197 - top)).toEqual(black)
      if (left || top) expect(pixel(10, 10)).toEqual([255, 255, 255])
    }
  } finally {
    await task.destroy()
  }
})

it('stops mid-slide without reporting completion or disposing the deck', async () => {
  const deck = makeDeck()
  const controller = new AbortController()
  const onProgress = vi.fn()
  deck.render = vi.fn(async (_number, _canvas, options) => {
    expect(options.signal).toBe(controller.signal)
    controller.abort()
  })
  await expect(exportPresentation(deck, {
    aspect: 1, framesFor: () => frames, signal: controller.signal, onProgress,
  })).rejects.toMatchObject({ name: 'AbortError' })
  expect(deck.render).toHaveBeenCalledTimes(1)
  expect(onProgress).not.toHaveBeenCalled()
  expect(deck.dispose).not.toHaveBeenCalled()
})

it('falls back to the source canvas if offscreen JPEG encoding is unavailable', async () => {
  const drawImage = vi.fn()
  const offscreen = vi.fn(async () => { throw new Error('JPEG encoding unavailable') })
  vi.stubGlobal('OffscreenCanvas', class {
    getContext() { return { drawImage } }
    convertToBlob() { return offscreen() }
  })
  const blob = await exportPresentation(makeDeck(), { aspect: 2, framesFor: () => [] })
  expect(drawImage).toHaveBeenCalledTimes(2)
  expect(offscreen).toHaveBeenCalledTimes(2)
  const doc = await PDFDocument.load(await blob.arrayBuffer())
  expect(doc.getPageCount()).toBe(2)
})

it('identifies the failing source slide', async () => {
  const deck = makeDeck()
  deck.getPage = async () => { throw new Error('Unreadable page') }
  await expect(exportPresentation(deck, { aspect: 1, framesFor: () => [] }))
    .rejects.toThrow('slide 1: Unreadable page')
})

it('cancels a pending metadata read without waiting for the deck', async () => {
  const deck = makeDeck()
  const controller = new AbortController()
  deck.getPage = () => {
    queueMicrotask(() => controller.abort())
    return new Promise(() => {})
  }
  await expect(exportPresentation(deck, {
    aspect: 1, framesFor: () => [], signal: controller.signal,
  })).rejects.toMatchObject({ name: 'AbortError' })
  expect(deck.dispose).not.toHaveBeenCalled()
})

it('counts remaining overviews against the page budget before rendering', async () => {
  const deck = makeDeck()
  deck.render = vi.fn()
  await expect(exportPresentation(deck, {
    aspect: 1, framesFor: () => Array(999).fill(frames[0]),
  })).rejects.toThrow('1000 output pages')
  expect(deck.render).not.toHaveBeenCalled()
})
