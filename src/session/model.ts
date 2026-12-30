import { evaluateFrames, frameFromRect, planPage } from '../engine/framing'
import type { PageInfo, PlanOptions, Rect, Size } from '../engine/types'

export const rows = [.082, .062, .046, .035, .026, .0185] as const
export const defaultRow = 3
export type Edits = ReadonlyMap<number, Rect[]>

export function planOptions(screen: Size, row: number): PlanOptions {
  // On a tall phone, base the line size on its width so the chart still fits.
  const aspect = screen.width / screen.height
  return { aspect, target: rows[row] * Math.min(1, 1.15 * aspect) }
}

export function planFor(page: PageInfo, options: PlanOptions, edits: Edits) {
  const custom = edits.get(page.pageNumber)
  if (!custom) return planPage(page, options)
  const frames = custom.map(rect => frameFromRect(page, rect, options.aspect))
  return evaluateFrames(page, options, frames)
}

export function fit(source: Size, box: Size) {
  const scale = Math.min(box.width / source.width, box.height / source.height)
  return { width: source.width * scale, height: source.height * scale }
}

export function relativeRect(rect: Rect, page: Size) {
  return {
    left: `${100 * rect.x / page.width}%`,
    top: `${100 * rect.y / page.height}%`,
    width: `${100 * rect.width / page.width}%`,
    height: `${100 * rect.height / page.height}%`,
  }
}

export type Cursor = { page: number; view: number }
export const first: Cursor = { page: 1, view: 0 }

// A negative view means the final close-up of the previous slide. Its plan
// may still be loading when the presenter goes back.
export function currentView(cursor: Cursor, frameCount: number) {
  return cursor.view < 0 ? frameCount : Math.min(cursor.view, frameCount)
}

export function advance(cursor: Cursor, count: number, pages: number, direction: 1 | -1) {
  const view = currentView(cursor, count) + direction
  if (view < 0) return cursor.page > 1 ? { page: cursor.page - 1, view: -1 } : first
  if (view <= count) return { page: cursor.page, view }
  if (cursor.page < pages) return { page: cursor.page + 1, view: 0 }
  return null
}
