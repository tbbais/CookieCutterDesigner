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

/** Zoom limits for the window width in mm. */
export const MIN_VIEW_W = 2
export const MAX_VIEW_W = 2000

export function clampViewWidth(v: View): View {
  return { ...v, w: Math.min(MAX_VIEW_W, Math.max(MIN_VIEW_W, v.w)) }
}

/**
 * Two-finger gesture: the view after the fingers moved from midpoint `m0` / distance `d0` to `m1` / `d1`
 * (screen px relative to the top-left of a `width` x `height` px canvas), starting from `start`.
 * The world point under the start midpoint ends up under the new midpoint (zoom plus pan).
 */
export function pinchView(
  start: View,
  width: number,
  height: number,
  m0: Vec2,
  m1: Vec2,
  d0: number,
  d1: number,
): View {
  if (width <= 0 || height <= 0 || d0 <= 0 || d1 <= 0) return start
  const w = Math.min(MAX_VIEW_W, Math.max(MIN_VIEW_W, (start.w * d0) / d1))
  const k0 = start.w / width
  const k1 = w / width
  const wx = start.cx + (m0[0] - width / 2) * k0
  const wy = start.cy - (m0[1] - height / 2) * k0
  return { cx: wx - (m1[0] - width / 2) * k1, cy: wy + (m1[1] - height / 2) * k1, w }
}
