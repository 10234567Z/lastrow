import { readFile } from 'node:fs/promises'
import { createCanvas } from '@napi-rs/canvas'
import { degrees, PDFDocument, PDFName, PDFNumber, rgb } from 'pdf-lib'
import { GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { afterEach, beforeAll, expect, it } from 'vitest'
import { planFor, planOptions } from '../session/model'
import { openPdf, type SlideDeck } from './pdf'

let file: File
let deck: SlideDeck | undefined
const workerUrl = GlobalWorkerOptions.workerSrc

beforeAll(async () => {
  // Node uses PDF.js's in-process worker. Resolve it from the PDF.js module
  // itself, since the browser's Vite asset URL is not a local filesystem URL.
  GlobalWorkerOptions.workerSrc = './pdf.worker.mjs'
  const doc = await PDFDocument.create()
  const page = doc.addPage([300, 200])
  page.drawText('Distance', { x: 30, y: 150, size: 20 })
  page.drawText('9', { x: 30, y: 15, size: 6 })
  page.drawText('Speed', { x: 18, y: 30, size: 10, rotate: degrees(90) })
  page.drawText('X', { x: 100, y: 75, size: 10 })
  page.drawText('axis', { x: 109, y: 75, size: 10 })
  page.drawText('Y', { x: 150, y: 75, size: 10 })
  const rotated = doc.addPage([300, 200])
  rotated.setCropBox(20, 10, 200, 100)
  rotated.setRotation(degrees(90))
  rotated.node.set(PDFName.of('UserUnit'), PDFNumber.of(2))
  rotated.drawText('Axis', { x: 40, y: 80, size: 12 })
  rotated.drawRectangle({ x: 100, y: 30, width: 20, height: 20, color: rgb(1, 0, 0) })
  doc.addPage([100, 50])
  file = new File([new Uint8Array(await doc.save())], 'slides.pdf')
  return () => { GlobalWorkerOptions.workerSrc = workerUrl }
})

afterEach(async () => {
  await deck?.dispose()
  deck = undefined
})

function surface() {
  return createCanvas(1, 1) as unknown as HTMLCanvasElement
}

it('extracts em sizes independently of text direction and preserves single digits', async () => {
  deck = await openPdf(file)
  expect(deck.pageCount).toBe(3)
  const [page, samePage] = await Promise.all([deck.getPage(1), deck.getPage(1)])
  expect(page).toBe(samePage)
  expect(page).toMatchObject({ pageNumber: 1, width: 300, height: 200 })
  const heading = page.runs.find(run => run.text === 'Distance')!
  expect(heading).toMatchObject({ x: 30, size: 20 })
  expect(heading.y).toBeLessThan(50)
  expect(heading.y + heading.height).toBeGreaterThan(50)
  expect(page.runs).toContainEqual(expect.objectContaining({ text: '9', size: 6 }))
  expect(page.runs.map(run => run.text)).toEqual(expect.arrayContaining(['X axis', 'Y']))
  const vertical = page.runs.find(run => run.text === 'Speed')!
  expect(vertical.height).toBeGreaterThan(vertical.width * 2)
  expect(vertical.size).toBeCloseTo(10)
  expect((await deck.getPage(3)).runs).toEqual([])
  await expect(deck.getPage(0)).rejects.toBeInstanceOf(RangeError)
  await expect(deck.getPage(4)).rejects.toBeInstanceOf(RangeError)
})

it('aligns rotated, cropped and scaled page coordinates with actual rendered pixels', async () => {
  deck = await openPdf(file)
  const page = await deck.getPage(2)
  expect(page).toMatchObject({ width: 200, height: 400 })
  const [axis] = page.runs
  expect(axis).toMatchObject({ text: 'Axis', size: 24, y: 40 })
  expect(axis.x).toBeLessThan(140)
  expect(axis.x + axis.width).toBeGreaterThan(140)
  expect(axis.height).toBeGreaterThan(axis.width)
  const canvas = surface()
  await deck.render(2, canvas, {
    rect: { x: 40, y: 160, width: 80, height: 40 },
    width: 120, height: 200, pixelRatio: 2,
  })
  expect([canvas.width, canvas.height]).toEqual([240, 120])
  const ctx = canvas.getContext('2d')!
  expect([...ctx.getImageData(2, 2, 1, 1).data]).toEqual([255, 0, 0, 255])
  expect([...ctx.getImageData(117, 117, 1, 1).data]).toEqual([255, 0, 0, 255])
  expect([...ctx.getImageData(122, 2, 1, 1).data]).toEqual([255, 255, 255, 255])
})

it('keeps both lesson graphs intact on phones, tablets, projectors and wide screens', async () => {
  const data = await readFile('docs/shortest-paths.pdf')
  deck = await openPdf(new File([new Uint8Array(data)], 'lesson.pdf'))
  for (const n of [1, 2]) {
    const page = await deck.getPage(n)
    const labels = page.runs.filter(r => r.y > 150 && /^[A-D\d.]+$/.test(r.text))
    expect(labels).toHaveLength(8)
    for (const [width, height, line] of [
      [390, 844, 4], [720, 1080, 4], [800, 1000, 4], [1024, 768, 5], [1280, 720, 4], [1680, 720, 4],
    ]) {
      const options = planOptions({ width, height }, line - 1)
      const plan = planFor(page, options, new Map())
      const { rect, zoom } = plan.frames[0]
      expect(zoom).toBeGreaterThan(2)
      expect(plan.remaining.some(run => labels.includes(run))).toBe(false)
      // The node circles extend beyond the text boxes.
      for (const run of labels) {
        expect(Math.min(run.x - rect.x, run.y - rect.y,
          rect.x + rect.width - run.x - run.width, rect.y + rect.height - run.y - run.height)).toBeGreaterThan(14)
      }
      if (width === 1280) expect(plan.frames).toHaveLength(1)
    }
  }
})

it('cancels stale work on a reused canvas and closes the deck idempotently', async () => {
  deck = await openPdf(file)
  const canvas = surface()
  const options = { width: 150, height: 150, pixelRatio: 1 }
  const stale = deck.render(1, canvas, options)
  const latest = deck.render(3, canvas, options)
  await expect(stale).rejects.toMatchObject({ name: 'AbortError' })
  await latest
  expect([canvas.width, canvas.height]).toEqual([150, 75])
  const controller = new AbortController()
  const rendering = deck.render(1, canvas, { ...options, signal: controller.signal })
  controller.abort()
  await expect(rendering).rejects.toMatchObject({ name: 'AbortError' })
  await deck.dispose()
  await expect(deck.getPage(3)).rejects.toMatchObject({ name: 'AbortError' })
})

it('reports invalid inputs and can cancel before reading any data', async () => {
  await expect(openPdf(new File([], 'empty.pdf'))).rejects.toMatchObject({ code: 'empty' })
  await expect(openPdf(new File(['broken'], 'broken.pdf'))).rejects.toMatchObject({ code: 'invalid' })
  await expect(openPdf(file, { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' })
})

it('bounds extreme zoom requests and rejects a zero-area crop', async () => {
  deck = await openPdf(file)
  const canvas = surface()
  const options = { width: 100_000, height: 100_000, pixelRatio: 4 }
  const rect = { x: 0, y: 0, width: 100, height: 1 }
  await deck.render(3, canvas, { ...options, rect })
  expect(canvas.width).toBe(8192)
  expect(canvas.height).toBe(82)
  await expect(deck.render(3, canvas, { ...options, rect: { ...rect, height: 0 } }))
    .rejects.toBeInstanceOf(RangeError)
})
