import { Util, type PageViewport, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { TextRun } from './types'

type Content = Awaited<ReturnType<PDFPageProxy['getTextContent']>>

// Join consecutive fragments in their baseline coordinates, before rotation
// would make a narrow inter-word gap look like a large bounding-box overlap.
export function textRuns(content: Content, viewport: PageViewport): TextRun[] {
  const runs: TextRun[] = []
  let previous: { run: TextRun; x: number; y: number; dx: number; dy: number } | undefined
  let space = false

  for (const item of content.items) {
    if (!('str' in item)) continue
    const text = item.str.trim()
    if (!text) {
      if (item.hasEOL) previous = undefined
      space ||= !!item.str
      continue
    }

    const style = content.styles[item.fontName]
    const [a, b, c, d, x, y] = Util.transform(viewport.transform, item.transform)
    const size = Math.hypot(c, d)
    if (!Number.isFinite(size) || size <= 0) continue
    const angle = Math.atan2(b, a) + (style?.vertical ? Math.PI / 2 : 0)
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    const advance = Math.abs(style?.vertical ? item.height : item.width) * viewport.userUnit
      || size * 0.5
    const ascent = style?.ascent || (style?.descent ? 1 + style.descent : 0.8)
    const top = Math.max(0.5, Math.min(1.2, ascent)) * size
    const bottom = Math.max(0.1, Math.min(0.5, -(style?.descent || -0.2))) * size

    // Project both the baseline segment and the font's ascent/descent onto
    // each viewport axis. Clip to the visible crop box, including edge labels.
    const left = Math.max(0, x + Math.min(0, dx * advance) + Math.min(dy * top, -dy * bottom))
    const right = Math.min(viewport.width, x + Math.max(0, dx * advance) + Math.max(dy * top, -dy * bottom))
    const upper = Math.max(0, y + Math.min(0, dy * advance) + Math.min(-dx * top, dx * bottom))
    const lower = Math.min(viewport.height, y + Math.max(0, dy * advance) + Math.max(-dx * top, dx * bottom))
    if (!(right > left && lower > upper)) {
      previous = undefined
      continue
    }

    let run: TextRun = { text, size, x: left, y: upper, width: right - left, height: lower - upper }
    if (previous && item.dir !== 'rtl') {
      const px = x - previous.x
      const py = y - previous.y
      const gap = dx * px + dy * py
      if (
        dx * previous.dx + dy * previous.dy > 0.9999 &&
        Math.abs(dx * py - dy * px) < size * 0.12 &&
        Math.abs(previous.run.size - size) < size * 0.08 &&
        gap >= -0.15 * size && gap < 0.45 * size
      ) {
        run = previous.run
        run.text += (space || gap > 0.12 * size || /^\s/.test(item.str) ? ' ' : '') + text
        run.width = Math.max(run.x + run.width, right) - Math.min(run.x, left)
        run.height = Math.max(run.y + run.height, lower) - Math.min(run.y, upper)
        run.x = Math.min(run.x, left)
        run.y = Math.min(run.y, upper)
      }
    }
    if (run !== previous?.run) runs.push(run)
    previous = item.hasEOL || item.dir === 'rtl' ? undefined
      : { run, x: x + dx * advance, y: y + dy * advance, dx, dy }
    space = /\s$/.test(item.str)
  }
  return runs
}
