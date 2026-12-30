import { expect, it } from 'vitest'
import { advance, currentView, first, fit, guideBadges, planFor, planOptions, rows } from './model'

it('uses the on-screen line height to plan for both wide and tall displays', () => {
  for (const screen of [{ width: 1920, height: 1080 }, { width: 375, height: 800 }]) {
    const { aspect, target } = planOptions(screen, 3)
    expect(aspect).toBeCloseTo(screen.width / screen.height)
    expect(target * screen.height).toBeCloseTo(rows[3] * Math.min(screen.width * 1.15, screen.height))
  }
  expect(fit({ width: 9, height: 16 }, { width: 1600, height: 900 })).toEqual({ width: 506.25, height: 900 })
})

it('keeps manual choices when recalibrating and restores automatic framing on reset', () => {
  const page = { pageNumber: 4, width: 800, height: 500, runs: [
    { x: 120, y: 90, width: 16, height: 12, size: 12, text: '34' },
  ] }
  const options = { aspect: 1.6, target: .045 }
  const selected = { x: 80, y: 50, width: 320, height: 200 }
  expect(planFor(page, options, new Map([[4, []]])).frames).toHaveLength(0)
  const edits = new Map([[4, [selected]]])
  expect(planFor(page, options, edits).covered).toHaveLength(1)
  expect(planFor(page, { ...options, target: .08 }, edits).remaining).toHaveLength(1)
  const portrait = planFor(page, { ...options, aspect: .5 }, edits)
  expect(portrait.frames[0].rect).toEqual(selected)
  expect(portrait.frames[0].zoom).toBeCloseTo(2.5)
  expect(planFor(page, options, new Map()).frames).toHaveLength(1)
})

it('keeps numbered targets distinct on nested and overlapping phone guides', () => {
  const box = { width: 366, height: 206 }
  const rects = [
    { x: 8, y: 0, width: 447, height: 540 },
    { x: 0, y: 0, width: 606, height: 540 },
    { x: 0, y: 0, width: 606, height: 540 },
  ]
  const labels = guideBadges(rects, { width: 960, height: 540 }, box, 20)
  expect(labels[0].left).toBeCloseTo(3)
  expect(labels[1].left).toBeGreaterThan(150)
  expect(labels[2].top).toBeGreaterThan(150)
})

it('visits each overview, reverses across slide boundaries and stops at the end', () => {
  expect(advance(first, 0, 3, -1)).toEqual(first)
  expect(advance(first, 0, 3, 1)).toEqual({ page: 2, view: 0 })
  const back = advance({ page: 3, view: 0 }, 0, 3, -1)!
  expect(currentView(back, 2)).toBe(2)
  expect(advance(back, 2, 3, -1)).toEqual({ page: 2, view: 1 })
  expect(advance({ page: 3, view: 1 }, 1, 3, 1)).toBeNull()
})
