import type { Frame, PageInfo, PagePlan, PlanOptions, Rect, Size, TextRun } from './types'

const EPS = 1e-8
const MIN_AUTO_ZOOM = 1.05
const MAX_ZOOM = 6
const right = (r: Rect) => r.x + r.width
const bottom = (r: Rect) => r.y + r.height
const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max))
const isLabel = (r: TextRun) => r.width <= 3 * r.size

function inset(outer: Rect, r: Rect) {
  return Math.min(r.x - outer.x, r.y - outer.y, right(outer) - right(r), bottom(outer) - bottom(r))
}

// Page units per display height, including any letterboxing.
const span = (r: Size, aspect: number) => Math.max(r.height, r.width / aspect)

function contains(outer: Rect, inner: Rect) {
  return inner.x >= outer.x - EPS && inner.y >= outer.y - EPS &&
    right(inner) <= right(outer) + EPS && bottom(inner) <= bottom(outer) + EPS
}

function windowAt(page: Size, cx: number, cy: number, height: number, aspect: number): Rect {
  const width = Math.min(page.width, height * aspect)
  height = Math.min(page.height, height)
  return { width, height, x: clamp(cx - width / 2, page.width - width),
    y: clamp(cy - height / 2, page.height - height) }
}

export function frameFromRect(page: Size, selection: Rect, aspect: number): Frame {
  const x1 = clamp(Math.min(selection.x, right(selection)), page.width)
  const x2 = clamp(Math.max(selection.x, right(selection)), page.width)
  const y1 = clamp(Math.min(selection.y, bottom(selection)), page.height)
  const y2 = clamp(Math.max(selection.y, bottom(selection)), page.height)
  const height = span({ width: x2 - x1, height: y2 - y1 }, aspect)
  if (!(height > 0) || !Number.isFinite(height)) {
    return { rect: { x: 0, y: 0, width: page.width, height: page.height }, zoom: 1 }
  }
  const rect = windowAt(page, (x1 + x2) / 2, (y1 + y2) / 2, height, aspect)
  return frameAtBounds(page, rect, aspect)
}

/** Keep the approved crop intact if the screen or export aspect changes. */
export function frameAtBounds(page: Size, rect: Rect, aspect: number): Frame {
  return { rect, zoom: span(page, aspect) / span(rect, aspect) }
}

function regionsOf(page: PageInfo) {
  const seen = new Set<string>()
  const runs = page.runs.filter(r => {
    const text = r.text.trim()
    if (!text || /^[\s\u200b-\u200f\ufeff]+$|^([._·…–—-])\1{2,}$/u.test(text)) return false
    if (!(r.size > 0 && Number.isFinite(r.size) && r.width > 0 && r.height > 0 &&
      r.x >= -EPS && r.y >= -EPS && right(r) <= page.width + EPS && bottom(r) <= page.height + EPS)) return false
    // PDFs sometimes paint the same glyphs twice to simulate bold.
    const key = [r.x, r.y, r.width, r.height, r.size].map(n => Math.round(n * 4)).join(':') + ':' + text
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return runs.filter(r => {
    if (r.y > page.height * .055 && bottom(r) < page.height * .945) return true
    const number = /^(?:page\s*)?(\d+)(?:\s*(?:of|\/)\s*\d+)?$/i.exec(r.text.trim())
    if (!number || Number(number[1]) !== page.pageNumber) return true
    return runs.some(s => s !== r && Math.max(s.x - right(r), r.x - right(s),
      s.y - bottom(r), r.y - bottom(s)) < 3 * r.size)
  })
}

function assess(regions: TextRun[], page: Size, { aspect, target }: PlanOptions, frames: Frame[]): PagePlan {
  const threshold = span(page, aspect) * target
  const small = regions.filter(r => r.size + EPS < threshold)
  const covered: TextRun[] = []
  const remaining: TextRun[] = []
  for (const run of small) {
    const readable = frames.some(({ rect }) => contains(rect, run) &&
      run.size + EPS >= span(rect, aspect) * target)
    if (readable) covered.push(run)
    else remaining.push(run)
  }
  return { frames, regions, small, covered, remaining }
}

export function evaluateFrames(page: PageInfo, options: PlanOptions, frames: Frame[]): PagePlan {
  return assess(regionsOf(page), page, options, frames)
}

function bounds(items: Rect[]): Rect {
  let x = Infinity, y = Infinity, x2 = 0, y2 = 0
  for (const r of items) {
    x = Math.min(x, r.x)
    y = Math.min(y, r.y)
    x2 = Math.max(x2, right(r))
    y2 = Math.max(y2, bottom(r))
  }
  return { x, y, width: x2 - x, height: y2 - y }
}

// Consider both local neighborhoods and the largest legible window around
// each anchor. Corner placements also catch clusters with an empty center.
function candidates(page: Size, { aspect, target }: PlanOptions, todo: TextRun[], regions: TextRun[]) {
  const overview = span(page, aspect)
  const seen = new Set<string>()
  const frames: Frame[] = []
  function add(rect: Rect) {
    const key = [rect.x, rect.y, rect.width, rect.height].map(n => n.toFixed(4)).join(':')
    if (seen.has(key)) return
    seen.add(key)
    frames.push({ rect, zoom: overview / span(rect, aspect) })
  }
  function fit(group: TextRun[]) {
    if (!group.length) return
    let em = Infinity
    for (const r of group) em = Math.min(em, r.size)
    const max = em / target
    const box = bounds(group)
    if (span(box, aspect) > max + EPS) return
    const labels = group.length >= 3 && group.every(isLabel)
    function padded(b: Rect) {
      const paddedWidth = b.width + 3 * em, paddedHeight = b.height + 3 * em
      const ideal = Math.max(paddedWidth / aspect, paddedHeight)
      const h = Math.min(max, Math.max(ideal, 13 * em, overview / MAX_ZOOM))
      const full = windowAt(page, b.x + b.width / 2, b.y + b.height / 2, h, aspect)
      add(full)
      // A wide or tall display can pull unrelated sentence fragments into a
      // diagram. Also score a padded box around the labels at the same zoom.
      if (!labels || Math.min(b.width, b.height) <= 4 * em) return
      const width = Math.min(full.width, Math.max(paddedWidth, full.width / 2))
      const height = Math.min(full.height, Math.max(paddedHeight, full.height / 2))
      if (Math.abs(span({ width, height }, aspect) - h) > EPS) return
      if (width < full.width - 2 * em || height < full.height - 2 * em) {
        add({
          x: clamp(b.x + (b.width - width) / 2, page.width - width),
          y: clamp(b.y + (b.height - height) / 2, page.height - height),
          width, height,
        })
      }
    }
    padded(box)
    // Keep nearby, already readable labels (e.g. nodes around edge weights)
    // with the group if this still gives every small run enough magnification.
    if (group.length > 40) return
    const context: Rect[] = [box]
    for (const r of regions) {
      if (r.size >= em && r.size <= 1.8 * em &&
        Math.max(box.x - r.x, box.y - r.y, right(r) - right(box), bottom(r) - bottom(box)) <= 6 * em) {
        context.push(r)
      }
    }
    const expanded = bounds(context)
    if (span(expanded, aspect) <= max) padded(expanded)
  }
  fit(todo)
  // A caption can be wider than the entire diagram it describes.
  const labels = todo.filter(isLabel)
  if (labels.length >= 3 && labels.length < todo.length) fit(labels)
  const sorted = [...todo].sort((a, b) => a.y - b.y || a.x - b.x)
  // Bound search work independently of glyph count on dense pages.
  const samples = Math.min(sorted.length > 1000 ? 36 : 80, sorted.length)
  for (let i = 0; i < samples; i++) {
    const r = sorted[Math.round(i * (sorted.length - 1) / Math.max(1, samples - 1))]
    const h = r.size / target
    const probe = (fx: number, fy: number, height: number) => {
      const cx = r.x + r.width / 2 + fx * (height * aspect - r.width)
      const cy = r.y + r.height / 2 + fy * (height - r.height)
      const rect = windowAt(page, cx, cy, height, aspect)
      // Recentering a group can slice through adjacent lines. Also score
      // the largest original window that meets the target.
      if (height === h) add(rect)
      const group = []
      for (const s of todo) {
        if (s.size + EPS >= r.size && contains(rect, s)) group.push(s)
      }
      fit(group)
    }
    probe(0, 0, h)
    if (h > 13 * r.size) probe(0, 0, 13 * r.size)
    for (const x of [-.5, .5]) for (const y of [-.5, .5]) probe(x, y, h)
  }
  return frames
}

function marginalRuns(page: Size, regions: TextRun[], small: TextRun[]) {
  const margin = new Set<TextRun>()
  const titles = new Set<TextRun>()
  const smallSet = new Set(small)
  for (const top of [true, false]) {
    // Inspect the whole outer line: a superscript may be its only small run.
    // Don't merge a nearby caption or the last line of a paragraph into it.
    const distance = (r: Rect) => top ? r.y : page.height - bottom(r)
    const edge = regions.filter(r => distance(r) + r.height <= page.height * (top ? .1 : .08))
    if (!edge.length) continue
    const outer = edge.reduce((a, b) => distance(a) < distance(b) ? a : b)
    const band = edge.filter(r => Math.abs(r.y + r.height / 2 - outer.y - outer.height / 2)
      <= .45 * Math.max(outer.height, r.height))
    const box = bounds(band)
    const length = band.reduce((sum, r) => sum + r.width / r.size, 0)
    // Require widely separated fields with substantial text to suppress
    // a line on its own. Short axis labels or a lone caption stay eligible.
    if (!band.some(r => r.width >= 4 * r.size)) continue
    const ink = band.reduce((sum, r) => sum + r.width, 0)
    if (box.width >= .65 * page.width && box.width - ink >= .1 * page.width &&
      length >= 10) {
      for (const r of band) margin.add(r)
    } else if (length >= 5 && band.length === edge.length && band.every(r => smallSet.has(r))) {
      for (const r of band) titles.add(r)
    }
  }
  // Less certain running titles only yield to actual detail elsewhere.
  if (small.some(r => !margin.has(r) && !titles.has(r))) {
    for (const r of titles) margin.add(r)
  }
  return margin
}

// On a tall screen a column can use the full width and still have room above
// and below. Exclude fragments of a wider heading or footer in that spare
// space, without changing scale or cutting through a different line.
function trimColumn(frame: Frame, regions: TextRun[], options: PlanOptions): Frame {
  const { rect } = frame
  const height = rect.width / options.aspect
  if (height <= rect.height + EPS) return frame
  const visible = regions.filter(r => right(r) > rect.x && r.x < right(rect) &&
    bottom(r) > rect.y && r.y < bottom(rect))
  const keep = visible.filter(r => contains(rect, r) && r.size + EPS >= height * options.target)
  if (!keep.length) return frame
  const band = bounds(keep)
  let above = rect.y, below = bottom(rect)
  for (const r of visible) {
    if (contains(rect, r)) continue
    if (bottom(r) < band.y) above = Math.max(above, bottom(r))
    if (r.y > bottom(band)) below = Math.min(below, r.y)
  }
  const clear = (y: number) => visible.every(r => r.y >= y || bottom(r) <= y)
  const start = (above + band.y) / 2
  const end = (below + bottom(band)) / 2
  const y = above > rect.y && clear(start) ? start : rect.y
  const y2 = below < bottom(rect) && clear(end) ? end : bottom(rect)
  return { rect: { ...rect, y, height: y2 - y }, zoom: frame.zoom }
}

export function planPage(page: PageInfo, options: PlanOptions): PagePlan {
  const { aspect, target, limit = 3 } = options
  const regions = regionsOf(page)
  const frames: Frame[] = []
  let plan = assess(regions, page, options, frames)
  const overviewTarget = span(page, aspect) * target
  const minSize = overviewTarget / MAX_ZOOM
  const margins = marginalRuns(page, regions, plan.small)
  const content = regions.filter(r => !margins.has(r))
  while (frames.length < Math.floor(limit)) {
    const todo = plan.remaining.filter(r => !margins.has(r) && r.size + EPS >= minSize &&
      span(r, aspect) * target <= r.size + EPS)
    if (!todo.length) break
    let best: Frame | undefined
    // Skip a stop if the cost of clipping surrounding text outweighs its gain.
    let bestScore = 0
    for (const frame of candidates(page, options, todo, content)) {
      // A line just under the target can otherwise add a second view that
      // looks identical to the overview and rounds to 1.0× in review.
      if (frame.zoom < MIN_AUTO_ZOOM) continue
      const { rect } = frame
      const threshold = span(rect, aspect) * target
      let gain = 0, cuts = 0, context = 0, tight = 0, labels = 0, neighbors = 0
      for (const r of todo) {
        if (r.size + EPS < threshold || !contains(rect, r)) continue
        gain++
        if (isLabel(r)) labels++
        if (inset(rect, r) < .5 * r.size) tight++
      }
      if (!gain) continue
      for (const r of regions) {
        if (right(r) <= rect.x || bottom(r) <= rect.y || r.x >= right(rect) || r.y >= bottom(rect)) continue
        if (!contains(rect, r)) cuts += margins.has(r) ? .25 : 1
        else if (r.size + EPS >= threshold && !margins.has(r)) {
          context++
          if (r.size + EPS >= overviewTarget && isLabel(r) && inset(rect, r) >= .75 * r.size) neighbors++
        }
      }
      // Leave room for the marks around already legible labels, such as the
      // circles around graph nodes next to a cluster of small edge weights.
      const padding = gain >= 3 && labels === gain ? Math.min(neighbors, gain) : 0
      const score = gain + .08 * (Math.min(context, gain * 2) + padding) - .4 * cuts -
        .12 * tight - .7 * gain / frame.zoom
      if (score > bestScore) {
        bestScore = score
        best = frame
      }
    }
    if (!best) break
    frames.push(trimColumn(best, regions, options))
    plan = assess(regions, page, options, frames)
  }
  return plan
}
