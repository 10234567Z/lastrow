import { evaluateFrames, frameAtBounds, planPage } from '../engine/framing'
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
  const frames = custom.map(rect => frameAtBounds(page, rect, options.aspect))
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

// Convert a screen-space control back to PDF coordinates, including margins
// on either side of the fitted view. Leave a small gap around text.
export function coversText(regions: Rect[], view: Rect, screen: Size, control: Rect) {
  const scale = Math.min(screen.width / view.width, screen.height / view.height)
  if (!scale) return false
  const x = view.x + view.width / 2 + (control.x - screen.width / 2 - 2) / scale
  const y = view.y + view.height / 2 + (control.y - screen.height / 2 - 2) / scale
  const right = Math.min(view.x + view.width, x + (control.width + 4) / scale)
  const bottom = Math.min(view.y + view.height, y + (control.height + 4) / scale)
  const left = Math.max(view.x, x)
  const top = Math.max(view.y, y)
  return right > left && bottom > top &&
    regions.some(r => r.x < right && r.y < bottom && r.x + r.width > left && r.y + r.height > top)
}

// Keep the usual upper-left position unless the badge would hide text or
// another guide's number, including when two crops are nested.
export function guideBadges(rects: Rect[], page: Size, box: Size, diameter: number, regions: Rect[]) {
  const placed: { x: number; y: number }[] = []
  return rects.map(rect => {
    const left = rect.x / page.width * box.width
    const top = rect.y / page.height * box.height
    const dx = Math.max(0, rect.width / page.width * box.width - diameter - 10)
    const dy = Math.max(0, rect.height / page.height * box.height - diameter - 10)
    const corners = [[0, 0], [dx, 0], [0, dy], [dx, dy], [dx / 2, 0], [dx / 2, dy], [0, dy / 2], [dx, dy / 2]]
    const points = corners.map(([x, y]) => ({
      x: Math.max(0, Math.min(left + x + 5, box.width - diameter)),
      y: Math.max(0, Math.min(top + y + 5, box.height - diameter)),
    }))
    const free = points.filter(p => placed.every(q =>
      Math.abs(p.x - q.x) >= diameter + 3 || Math.abs(p.y - q.y) >= diameter + 3))
    const chosen = free.find(p => !coversText(regions, { ...page, x: 0, y: 0 }, box,
      { ...p, width: diameter, height: diameter })) ?? free[0] ?? points[0]
    placed.push(chosen)
    return { left: chosen.x - left - 2, top: chosen.y - top - 2, width: diameter, height: diameter }
  })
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
