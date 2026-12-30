import { describe, expect, it } from 'vitest'
import { evaluateFrames, frameFromRect, planPage } from './framing'
import type { PageInfo, Rect, TextRun } from './types'

const options = { aspect: 2, target: .04 }
const run = (x: number, y: number, size = 12, text = 'East', width = 26): TextRun =>
  ({ x, y, size, text, width, height: size })
const page = (...runs: TextRun[]): PageInfo => ({ width: 1000, height: 500, pageNumber: 7, runs })

function inside(r: Rect, box: Rect) {
  expect(r.x).toBeGreaterThanOrEqual(box.x - 1e-8)
  expect(r.y).toBeGreaterThanOrEqual(box.y - 1e-8)
  expect(r.x + r.width).toBeLessThanOrEqual(box.x + box.width + 1e-8)
  expect(r.y + r.height).toBeLessThanOrEqual(box.y + box.height + 1e-8)
}

describe('manual framing', () => {
  it('keeps a selection at a corner, shifting the extra space inward', () => {
    const rect = { x: 950, y: 390, width: 50, height: 110 }
    const frame = frameFromRect(page(), rect, 2)
    expect(frame.rect).toEqual({ x: 780, y: 390, width: 220, height: 110 })
    expect(frame.zoom).toBeCloseTo(500 / 110)
  })

  it('clips reversed drags to the page before centering', () => {
    const frame = frameFromRect(page(), { x: 150, y: 250, width: -180, height: -20 }, 1)
    expect(frame.rect).toEqual({ x: 0, y: 165, width: 150, height: 150 })
  })

  it('uses contain at both scales when the display is narrower than the page', () => {
    const frame = frameFromRect(page(), { x: 30, y: 100, width: 800, height: 100 }, 1)
    expect(frame.rect).toEqual({ x: 30, y: 0, width: 800, height: 500 })
    expect(frame.zoom).toBeCloseTo(1.25)
  })

  it('falls back to overview for a click', () => {
    expect(frameFromRect(page(), { x: 50, y: 50, width: 0, height: 0 }, 2).zoom).toBe(1)
  })
})

describe('evaluation', () => {
  it('requires complete containment and sufficient scale in the same frame', () => {
    const left = run(20, 50), crossing = run(90, 50), right = run(140, 50)
    const p = page(left, crossing, right, run(50, 80, 20))
    const frames = [0, 100].map(x => ({ rect: { x, y: 0, width: 100, height: 100 }, zoom: 1 }))
    frames.push({ rect: { x: 0, y: 0, width: 900, height: 400 }, zoom: 100 })
    const plan = evaluateFrames(p, options, frames)
    expect(plan.frames).toEqual(frames)
    expect(plan.small).toEqual([left, crossing, right])
    expect(plan.covered).toEqual([left, right])
    expect(plan.remaining).toEqual([crossing])
  })

  it('accepts equality at the target and handles width-limited overview and frame', () => {
    const p = page(run(100, 100, 20), run(150, 100, 19), run(200, 100, 40))
    const frame = { rect: { x: 0, y: 0, width: 500, height: 200 }, zoom: 2 }
    const plan = evaluateFrames(p, { ...options, aspect: 1 }, [frame])
    expect(plan.small).toEqual(p.runs.slice(0, 2))
    expect(plan.covered).toEqual([p.runs[0]])
  })

  it('filters broken geometry, leaders, spaces and overprints, preserving repeated labels', () => {
    const r = run(50, 200), other = run(50, 224)
    const p = page(r, { ...r, x: 50.01 }, other, run(50, 260, 10, '....'),
      run(50, 270, 12, '  '), run(0, 0, 0), run(-40, 80), run(900, 498),
      run(NaN, 5), run(0, Infinity), run(40, 30, 12, 'X', -2))
    expect(planPage(p, options).regions).toEqual([r, other])
  })

  it('ignores only isolated matching page numbers in the margin', () => {
    const p = page(run(900, 475, 10, '7'), run(240, 290, 10, '7'), run(30, 10, 10, '7'),
      run(60, 10, 10, '8'), run(70, 475, 10, '9'))
    expect(planPage(p, options).regions).toEqual(p.runs.slice(1))
  })
})

describe('automatic framing', () => {
  it.each([8, 479])('leaves a widely spaced running line at y = %i for manual review', y => {
    const fields = [run(10, y, 12, 'Course materials', 100), run(410, y, 12, 'Teaching staff', 90),
      run(893, y, 12, 'Spring term', 80)]
    const p = page(run(60, 180, 30, 'Slide body', 200), ...fields)
    const plan = planPage(p, options)
    expect(plan.frames).toEqual([])
    expect(plan.remaining).toEqual(fields)
    expect(evaluateFrames(p, options, [frameFromRect(p, fields[0], options.aspect)]).covered)
      .toEqual([fields[0]])
  })

  it('recognizes a footer even when only its superscript needs enlargement', () => {
    const suffix = run(184, 472, 12, 'rd', 11)
    const p = page(run(10, 472, 21, 'Conference 3', 170), suffix,
      run(716, 472, 21, 'Session notes', 190))
    const plan = planPage(p, options)
    expect(plan.remaining).toEqual([suffix])
    expect(plan.frames).toHaveLength(0)
  })

  it('prioritizes the line just above a footer and leaves a lone caption eligible', () => {
    const caption = run(180, 461, 12, 'Length of the shortest path', 230)
    const fields = [run(0, 482, 10, 'Department', 95), run(810, 482, 10, 'Term dates', 85)]
    for (const p of [page(caption), page(caption, ...fields)]) {
      const plan = planPage(p, options)
      expect(plan.frames).toHaveLength(1)
      expect(plan.covered).toContain(caption)
    }
  })

  it('keeps an axis of short labels eligible alongside other small text', () => {
    const p = page(run(40, 190), ...[0, 330, 660, 966].map(x => run(x, 480, 12, String(x))))
    expect(planPage(p, options).covered).toEqual(p.runs)
  })

  it('skips an isolated fragment when every view would cut several lines', () => {
    const p = page(run(490, 240, 10, '+', 6),
      ...[172, 195, 218, 260, 283, 306].map(y => run(30, y, 20, 'Wide line', 920)))
    const plan = planPage(p, options)
    expect(plan.frames).toEqual([])
    expect(plan.remaining).toEqual([p.runs[0]])
  })

  it('backs out to keep a wide surrounding line intact when the detail stays readable', () => {
    const p = page(run(487, 240), run(300, 180, 24, 'A contextual explanation', 400))
    const plan = planPage(p, options)
    expect(plan.covered).toEqual([p.runs[0]])
    expect(plan.frames).toHaveLength(1)
    for (const r of p.runs) inside(r, plan.frames[0].rect)
  })

  it('uses the implicit overview for empty and already legible pages', () => {
    for (const p of [page(), page(run(0, 0, 20), run(80, 80, 32))]) {
      expect(planPage(p, options)).toEqual({
        regions: p.runs, small: [], covered: [], remaining: [], frames: [],
      })
    }
  })

  it('skips a near-duplicate overview and still flags the title below the target', () => {
    const title = run(42, 70, 44, 'Which route is faster?', 474)
    const detail = run(200, 300, 16)
    const p = { ...page(title, detail), width: 960, height: 540 }
    for (const aspect of [16 / 9, 1366 / 650]) {
      const plan = planPage(p, { aspect, target: .082 })
      expect(plan.frames).toHaveLength(1)
      expect(plan.frames[0].zoom).toBeGreaterThan(2)
      expect(plan.covered).toEqual([detail])
      expect(plan.remaining).toEqual([title])
    }
  })

  it.each([60, 670])('keeps context around graph labels at x = %i', x => {
    const nodes = [run(x, 240, 22), run(x + 212, 240, 22),
      run(x + 106, 175, 22), run(x + 106, 305, 22)]
    const weights = [run(x + 52, 210), run(x + 160, 210), run(x + 52, 276), run(x + 160, 276)]
    const header = run(40, 24, 14, 'Lesson', 140)
    const p = page(header, ...nodes, ...weights, run(40, 65, 36, 'Where next?', 500))
    const plan = planPage(p, options)
    expect(plan.frames).toHaveLength(1)
    expect(plan.covered).toEqual(weights)
    expect(plan.remaining).toEqual([header])
    const { rect, zoom } = plan.frames[0]
    for (const r of [...nodes, ...weights]) inside(r, rect)
    expect(zoom).toBeGreaterThan(2)
    expect(zoom).toBeLessThan(4)
  })

  it('keeps a table together with padding even when the middle is empty', () => {
    const p = page(...[120, 180, 240].flatMap(y => [run(70, y), run(470, y)]))
    const plan = planPage(p, options)
    expect(plan.frames).toHaveLength(1)
    expect(plan.covered).toEqual(p.runs)
    const { rect } = plan.frames[0]
    expect(rect.x).toBeLessThan(70)
    expect(rect.x + rect.width).toBeGreaterThan(496)
  })

  it('uses separate views of long paragraphs without splitting lines', () => {
    const p = page(...[40, 600].flatMap(x => [120, 138, 156, 174].map(y =>
      run(x, y, 12, 'A readable line of text', 330))))
    const plan = planPage(p, options)
    expect(plan.frames).toHaveLength(2)
    expect(plan.remaining).toHaveLength(0)
    for (const frame of plan.frames) expect(evaluateFrames(p, options, [frame]).covered).toHaveLength(4)
  })

  it('leaves impossible lines and microscopic text outstanding', () => {
    const p = page(run(20, 100, 12, 'long line', 780), run(20, 180, 1))
    const plan = planPage(p, options)
    expect(plan.frames).toHaveLength(0)
    expect(plan.remaining).toEqual(p.runs)
  })

  it('keeps isolated short labels in opposite corners eligible', () => {
    const p = page(run(0, 0, 10, 'A'), run(974, 490, 10, 'B'), run(487, 240, 10, 'C'))
    const plan = planPage(p, options)
    expect(plan.covered).toEqual(p.runs)
    expect(plan.frames).toHaveLength(3)
  })

  it('can letterbox a tall close-up on a portrait page', () => {
    const p = { ...page(run(10, 320, 20), run(170, 720, 20)), width: 210, height: 1000 }
    const plan = planPage(p, options)
    expect(plan.frames).toHaveLength(1)
    expect(plan.frames[0].rect.width).toBe(210)
    expect(plan.covered).toEqual(p.runs)
  })

  it('keeps wider title and question fragments out of a narrow column on a tall display', () => {
    const title = run(42, 70, 44, 'Which route is faster?', 474)
    const footer = run(44, 474, 22, 'Choose a route and give the total time.', 455)
    const body = [run(44, 190, 32, 'Travel time', 284), run(44, 238, 24, 'Check the labels', 375),
      run(68, 306, 24, 'Via B', 240), run(68, 350, 24, 'Via C', 247)]
    const p = { ...page(title, ...body, footer), width: 960, height: 540 }
    const aspect = 390 / 844
    const settings = { aspect, target: .046 * 1.15 * aspect }
    const plan = planPage(p, settings)
    const column = plan.frames.find(f => evaluateFrames(p, settings, [f]).covered.includes(body[1]))!
    for (const r of body) inside(r, column.rect)
    expect(column.rect.y).toBeGreaterThan(title.y + title.height)
    expect(column.rect.y + column.rect.height).toBeLessThan(footer.y)
    expect(plan.covered).toContain(title)
    expect(plan.remaining).toEqual([footer])
  })

  it('a single manual frame can replace an automatic plan at a new target', () => {
    const p = page(run(35, 250, 14), run(800, 250, 12))
    const manual = frameFromRect(p, { x: 0, y: 100, width: 600, height: 300 }, 2)
    expect(evaluateFrames(p, options, [manual]).covered).toEqual([p.runs[0]])
    expect(evaluateFrames(p, { ...options, target: .05 }, [manual]).remaining).toEqual(p.runs)
  })

  it('honors the default and explicit limits and selects the densest area first', () => {
    const p = page(run(50, 90), run(900, 90), run(50, 420), run(900, 420), run(900, 390))
    expect(planPage(p, options).frames).toHaveLength(3)
    expect(planPage(p, { ...options, limit: 0 }).frames).toHaveLength(0)
    expect(planPage(p, { ...options, limit: 1 }).covered).toEqual(p.runs.slice(3))
    expect(planPage(p, { ...options, limit: 4 }).remaining).toHaveLength(0)
  })

  it('is deterministic on a dense page and agrees with manual evaluation', () => {
    const p = page(...Array.from({ length: 1200 }, (_, i) =>
      run(20 + i % 48 * 20, 20 + Math.floor(i / 48) * 18, 10, `${i}`, 16)))
    const runs = [...p.runs]
    const plan = planPage(p, options)
    expect(planPage(p, options)).toEqual(plan)
    expect(p.runs).toEqual(runs)
    expect(evaluateFrames(p, options, plan.frames)).toEqual(plan)
    expect(plan.covered.length).toBeGreaterThan(600)
    for (const frame of plan.frames) {
      inside(frame.rect, { x: 0, y: 0, width: p.width, height: p.height })
      expect(frame.zoom).toBeLessThanOrEqual(6)
      expect(frame.rect.width / frame.rect.height).toBeCloseTo(options.aspect)
    }
  })
})
