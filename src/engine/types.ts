export interface Size {
  width: number
  height: number
}

/** Unscaled, rotated PDF viewport units. Origin is the upper left. */
export interface Rect extends Size {
  x: number
  y: number
}

export interface TextRun extends Rect {
  text: string
  size: number
}

export interface PageInfo extends Size {
  pageNumber: number
  runs: TextRun[]
}

/** A close-up relative to the full slide, with no implicit overview frame. */
export interface Frame {
  rect: Rect
  zoom: number
}

export interface PlanOptions {
  /** Width / height of the presentation area. */
  aspect: number
  /** Chosen text height as a fraction of the presentation area's height. */
  target: number
  limit?: number
}

export interface PagePlan {
  frames: Frame[]
  regions: TextRun[]
  small: TextRun[]
  covered: TextRun[]
  remaining: TextRun[]
}
