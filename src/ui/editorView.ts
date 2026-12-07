import type { Vec2 } from '../geometry/types'

/** The visible window: center in world mm and width in mm (the height follows the screen aspect). */
export interface View {
  cx: number
  cy: number
  w: number
}

export const SNAP_STEP = 0.5

export function snapValue(v: number, step = SNAP_STEP): number {
  return Math.round(v / step) * step
}

export function snapPoint(p: Vec2, step = SNAP_STEP): Vec2 {
  return [snapValue(p[0], step), snapValue(p[1], step)]
}

/** A view that shows all points with a margin, for a screen of `width` x `height` px. */
export function fitView(points: readonly Vec2[], width: number, height: number, margin = 1.25): View {
  if (points.length === 0 || width <= 0 || height <= 0) return { cx: 0, cy: 0, w: 60 }
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const bw = Math.max(maxX - minX, 1)
  const bh = Math.max(maxY - minY, 1)
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w: Math.max(bw, (bh * width) / height) * margin }
}

const STEPS = [0.1, 0.5, 1, 2, 5, 10, 20, 50, 100]

/** Smallest "nice" grid step (mm) that is at least `minPx` pixels wide at `mmPerPx`. */
export function gridStep(mmPerPx: number, minPx = 14): number {
  return STEPS.find((s) => s / mmPerPx >= minPx) ?? STEPS[STEPS.length - 1]!
}

/** Zoom by `factor` (< 1 zooms in) keeping the world point `at` fixed on screen. */
export function zoomAt(view: View, at: Vec2, factor: number): View {
  return { cx: at[0] + (view.cx - at[0]) * factor, cy: at[1] + (view.cy - at[1]) * factor, w: view.w * factor }
}
