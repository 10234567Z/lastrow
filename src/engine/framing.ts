import type { Frame, PageInfo, PagePlan, PlanOptions, Rect, Size, TextRun } from './types'

const EPS = 1e-8
const MAX_ZOOM = 6
const right = (r: Rect) => r.x + r.width
const bottom = (r: Rect) => r.y + r.height
const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max))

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
  function add(box: Rect, height: number) {
    const rect = windowAt(page, box.x + box.width / 2, box.y + box.height / 2, height, aspect)
    const key = `${rect.x.toFixed(4)}:${rect.y.toFixed(4)}:${height.toFixed(4)}`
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
    function padded(b: Rect) {
      const height = span({ width: b.width + 3 * em, height: b.height + 3 * em }, aspect)
      add(b, Math.min(max, Math.max(height, 13 * em, overview / MAX_ZOOM)))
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

// A running header can arrive as several separate words. Discount only
// single-line bands with substantial text, keeping short edge labels eligible.
function marginalRuns(page: Size, small: TextRun[]) {
  const margin = new Set<TextRun>()
  const top = small.filter(r => bottom(r) <= page.height * .1)
  const foot = small.filter(r => r.y >= page.height * .92)
  for (const band of [top, foot]) {
    if (!band.length || band.length === small.length) continue
    const box = bounds(band)
    if (band.every(r => r.height * 1.5 >= box.height) &&
      band.reduce((sum, r) => sum + r.width / r.size, 0) >= 5) {
      for (const r of band) margin.add(r)
    }
  }
  if (margin.size === small.length) margin.clear()
  return margin
}

export function planPage(page: PageInfo, options: PlanOptions): PagePlan {
  const { aspect, target, limit = 3 } = options
  const regions = regionsOf(page)
  const frames: Frame[] = []
  let plan = assess(regions, page, options, frames)
  const minSize = span(page, aspect) * target / MAX_ZOOM
  const margins = marginalRuns(page, plan.small)
  while (frames.length < Math.floor(limit)) {
    const todo = plan.remaining.filter(r => r.size + EPS >= minSize && span(r, aspect) * target <= r.size + EPS)
    if (!todo.some(r => !margins.has(r))) break
    let best: Frame | undefined
    let bestScore = -Infinity
    for (const frame of candidates(page, options, todo, regions)) {
      const { rect } = frame
      const threshold = span(rect, aspect) * target
      let gain = 0, cuts = 0, context = 0, tight = 0
      let body = false
      for (const r of todo) {
        if (r.size + EPS < threshold || !contains(rect, r)) continue
        const margin = margins.has(r)
        if (!margin) body = true
        gain += margin ? .1 : 1
        if (Math.min(r.x - rect.x, r.y - rect.y, right(rect) - right(r), bottom(rect) - bottom(r)) < .5 * r.size) tight++
      }
      // Avoid a dedicated stop for an isolated running header or footer.
      if (!body) continue
      for (const r of regions) {
        if (right(r) <= rect.x || bottom(r) <= rect.y || r.x >= right(rect) || r.y >= bottom(rect)) continue
        if (!contains(rect, r)) cuts++
        else if (r.size + EPS >= threshold) context++
      }
      const score = gain + .08 * Math.min(context, gain * 2) - .4 * cuts -
        .12 * tight - .7 * gain / frame.zoom
      if (score > bestScore) {
        bestScore = score
        best = frame
      }
    }
    if (!best) break
    frames.push(best)
    plan = assess(regions, page, options, frames)
  }
  return plan
}
