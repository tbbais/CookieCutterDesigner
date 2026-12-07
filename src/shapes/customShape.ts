import { roundCorners } from '../geometry/offset'
import { boundingBox, dedupe, ensureCCW, normalizeOutline, type NormalizeTarget } from '../geometry/outline'
import type { DetailLine, Polygon, Vec2 } from '../geometry/types'
import type { ShapePreset } from './presets'

export type CustomShapeSource = 'drawn' | 'svg' | 'preset-copy' | 'photo'

export interface CustomShape {
  id: string
  name: string
  /**
   * Outline points in mm (any size; the outline is normalised when used).
   * With `mirror`: only the right half (x >= 0) from top center to bottom center.
   */
  points: Vec2[]
  mirror: boolean
  /** Corner radius in mm, 0 (sharp) to MAX_CORNER_RADIUS. */
  cornerRadius: number
  source: CustomShapeSource
  /**
   * Optional open detail lines (eyes, whiskers) in the same units as `points`. They become thin ribs in the
   * cutter, pusher slots and stamp grooves. Mapped to mm with the transform of resolveOutlineWithTransform.
   */
  details?: DetailLine[]
}

/** Limits for detail lines (also enforced by the project file validator). */
export const MAX_DETAIL_LINES = 40
export const MAX_DETAIL_POINTS = 200

export const MAX_CORNER_RADIUS = 2
/** Editable point budget when copying a preset (full outline / mirrored half). */
export const MAX_EDIT_POINTS = 60
export const MAX_EDIT_POINTS_HALF = 36

export const clampCornerRadius = (r: number): number =>
  Number.isFinite(r) ? Math.min(MAX_CORNER_RADIUS, Math.max(0, r)) : 0

const EPS = 1e-9

// ---------- resolving ----------

/**
 * The outline of the shape without corner rounding: mirrored if needed, deduplicated, CCW.
 * Needs no geometry init.
 */
export function resolveCustomShapeRaw(shape: Pick<CustomShape, 'points' | 'mirror'>): Polygon {
  let pts: Vec2[] = shape.points
  if (shape.mirror) {
    const right = shape.points.map(([x, y]) => [Math.max(0, x), y] as Vec2)
    const left = right
      .filter(([x]) => x > EPS) // points on the axis would be duplicated
      .reverse()
      .map(([x, y]) => [-x, y] as Vec2)
    pts = [...right, ...left]
  }
  return ensureCCW(dedupe(pts))
}

/** Round corners with `radius` mm; returns the input if rounding is 0 or would remove the shape. */
export function roundOutline(poly: Polygon, radius: number): Polygon {
  const r = clampCornerRadius(radius)
  if (r === 0 || poly.length < 3) return poly
  try {
    return roundCorners(poly, r)
  } catch {
    return poly
  }
}

/**
 * The outline of the shape in its own units (mm) including corner rounding (needs `await initGeometry()`
 * when cornerRadius > 0). To get a scaled outline with rounding in final mm, use resolveOutline instead.
 */
export function resolveCustomShape(shape: CustomShape): Polygon {
  return roundOutline(resolveCustomShapeRaw(shape), shape.cornerRadius)
}

export type OutlineSource = ShapePreset | CustomShape

function isCustom(source: OutlineSource): source is CustomShape {
  return 'points' in source
}

/**
 * One entry point for presets and custom shapes: the inner outline (mm, CCW, centered) scaled uniformly
 * to `size.width` (or `size.height`), with corners rounded afterwards, so `cornerRadius` is in real mm.
 * `cornerRadius` defaults to the custom shape's own radius, or 0 for presets.
 * Needs `await initGeometry()` when the radius is > 0.
 */
export function resolveOutline(source: OutlineSource, size: NormalizeTarget, cornerRadius?: number): Polygon {
  return resolveOutlineWithTransform(source, size, cornerRadius).polygon
}

/** Maps a point in shape space (the units of CustomShape.points) to mm: `p * scale + (tx, ty)`. */
export interface ShapeTransform {
  scale: number
  tx: number
  ty: number
}

/**
 * Like resolveOutline, but also returns the transform from the shape's own units to the final mm outline,
 * so detail lines can be placed with exactly the same scale and centering. The transform is the uniform
 * scale, the centering of the scaled outline, and the centering after corner rounding (rounding can move
 * the bounding box a little).
 */
export function resolveOutlineWithTransform(
  source: OutlineSource,
  size: NormalizeTarget,
  cornerRadius?: number,
): { polygon: Polygon; transform: ShapeTransform } {
  const base = isCustom(source) ? resolveCustomShapeRaw(source) : source.create()
  const radius = cornerRadius ?? (isCustom(source) ? source.cornerRadius : 0)
  const clean = ensureCCW(dedupe(base))
  const b = boundingBox(clean)
  const scale = size.width !== undefined ? size.width / b.width : size.height !== undefined ? size.height / b.height : 1
  const scaled = normalizeOutline(base, size)
  // normalizeOutline centered `clean * scale` on its bounding box center.
  const tx1 = -((b.minX + b.maxX) / 2) * scale
  const ty1 = -((b.minY + b.maxY) / 2) * scale
  const rounded = roundOutline(scaled, radius)
  const rb = boundingBox(rounded)
  const tx2 = -(rb.minX + rb.maxX) / 2
  const ty2 = -(rb.minY + rb.maxY) / 2
  return {
    polygon: normalizeOutline(rounded, {}),
    transform: { scale, tx: tx1 + tx2, ty: ty1 + ty2 },
  }
}

/** The detail lines of a shape; with `mirror` every line also gets a mirrored copy on the left half. */
export function resolveDetailLines(shape: Pick<CustomShape, 'mirror' | 'details'>): DetailLine[] {
  const lines = shape.details ?? []
  if (!shape.mirror) return lines
  return [...lines, ...lines.map((l) => l.map(([x, y]) => [-x, y] as Vec2))]
}

/** Apply a shape transform to detail lines (shape units to mm). */
export function mapDetailLines(lines: readonly DetailLine[], t: ShapeTransform): DetailLine[] {
  return lines.map((line) => line.map(([x, y]) => [x * t.scale + t.tx, y * t.scale + t.ty] as Vec2))
}

// ---------- preset -> custom ----------

function distToSeg(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const l2 = dx * dx + dy * dy
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

/** Douglas-Peucker on an open polyline; both end points are kept. */
export function simplifyPolyline(pts: readonly Vec2[], tol: number): Vec2[] {
  if (pts.length <= 2) return [...pts]
  const keep = new Array<boolean>(pts.length).fill(false)
  keep[0] = keep[pts.length - 1] = true
  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length) {
    const [s, e] = stack.pop()!
    let worst = -1
    let wi = -1
    for (let i = s + 1; i < e; i++) {
      const d = distToSeg(pts[i]!, pts[s]!, pts[e]!)
      if (d > worst) {
        worst = d
        wi = i
      }
    }
    if (worst > tol) {
      keep[wi] = true
      stack.push([s, wi], [wi, e])
    }
  }
  return pts.filter((_, i) => keep[i])
}

/** Douglas-Peucker on a closed polygon: split at the two points farthest from each other. */
export function simplifyClosed(poly: Polygon, tol: number): Polygon {
  if (poly.length <= 4) return [...poly]
  let a = 0
  for (let i = 1; i < poly.length; i++) if (poly[i]![0] < poly[a]![0]) a = i
  let b = 0
  let far = -1
  for (let i = 0; i < poly.length; i++) {
    const d = Math.hypot(poly[i]![0] - poly[a]![0], poly[i]![1] - poly[a]![1])
    if (d > far) {
      far = d
      b = i
    }
  }
  const n = poly.length
  const arc = (from: number, to: number) => {
    const out: Vec2[] = []
    for (let i = from; ; i = (i + 1) % n) {
      out.push(poly[i]!)
      if (i === to) break
    }
    return out
  }
  const first = simplifyPolyline(arc(a, b), tol)
  const second = simplifyPolyline(arc(b, a), tol)
  return [...first, ...second.slice(1, -1)]
}

function reduceTo<T>(simplify: (tol: number) => T[], max: number, startTol: number): T[] {
  let tol = startTol
  let out = simplify(tol)
  while (out.length > max && tol < 1e6) {
    tol *= 1.4
    out = simplify(tol)
  }
  return out
}

/**
 * If `poly` (CCW) is symmetric around x = 0 with a single crossing at the top and bottom, return the right
 * half from top to bottom (end points on the axis); otherwise null.
 */
export function extractRightHalf(poly: Polygon, tol: number): Vec2[] | null {
  const cw = [...poly].reverse()
  const n = cw.length
  // Symmetry: every mirrored vertex must lie on the outline.
  for (const [x, y] of cw) {
    let best = Infinity
    for (let i = 0; i < n; i++) best = Math.min(best, distToSeg([-x, y], cw[i]!, cw[(i + 1) % n]!))
    if (best > tol) return null
  }
  let enter = -1
  let leave = -1
  let enters = 0
  let leaves = 0
  let enterY = 0
  let leaveY = 0
  for (let i = 0; i < n; i++) {
    const a = cw[i]!
    const b = cw[(i + 1) % n]!
    const crossY = a[1] + ((b[1] - a[1]) * (0 - a[0])) / (b[0] - a[0] || 1)
    if (a[0] < -EPS && b[0] >= -EPS) {
      // entering the right half (b may sit exactly on the axis)
      enters++
      enter = i
      enterY = b[0] <= EPS ? b[1] : crossY
    } else if (a[0] > EPS && b[0] <= EPS) {
      leaves++
      leave = i
      leaveY = b[0] >= -EPS && b[0] <= EPS ? b[1] : crossY
    }
  }
  if (enters !== 1 || leaves !== 1) return null
  const half: Vec2[] = [[0, enterY]]
  for (let i = (enter + 1) % n; ; i = (i + 1) % n) {
    if (cw[i]![0] > EPS) half.push(cw[i]!)
    if (i === leave) break
  }
  half.push([0, leaveY])
  return half.length >= 3 ? half : null
}

/**
 * An editable copy of any outline or preset: symmetric shapes become a mirrored half, everything else a
 * full outline, reduced to a manageable number of points with Douglas-Peucker.
 */
export function customShapeFromOutline(
  outline: Polygon,
  meta: { id: string; name: string; source: CustomShapeSource },
): CustomShape {
  const width = boundingBox(outline).width || 1
  const startTol = width * 0.0005
  const centered = normalizeOutline(outline, {})
  const half = extractRightHalf(centered, width * 0.004)
  if (half) {
    return {
      ...meta,
      points: reduceTo((t) => simplifyPolyline(half, t), MAX_EDIT_POINTS_HALF, startTol),
      mirror: true,
      cornerRadius: 0,
    }
  }
  return {
    ...meta,
    points: reduceTo((t) => simplifyClosed(centered, t), MAX_EDIT_POINTS, startTol),
    mirror: false,
    cornerRadius: 0,
  }
}

/** Convert a preset (at its default width) to an editable custom shape. Needs `await initGeometry()` for the cat. */
export function customShapeFromPreset(preset: ShapePreset, meta?: { id?: string; name?: string }): CustomShape {
  return customShapeFromOutline(preset.create(), {
    id: meta?.id ?? `${preset.id}-copy`,
    name: meta?.name ?? preset.id,
    source: 'preset-copy',
  })
}

// ---------- point editing ----------

/** Minimum number of points: 3 for a full outline, 2 for a mirrored half. */
export const minPoints = (mirror: boolean): number => (mirror ? 2 : 3)

const clampX = (p: Vec2, mirror: boolean): Vec2 => (mirror && p[0] < 0 ? [0, p[1]] : p)

/**
 * Insert `p` on the edge closest to it. A full outline is closed (the edge from the last to the first
 * point counts); a mirrored half is open. Returns the new array and the index of the inserted point.
 * The point is placed on the edge itself (the projection of p), so the shape does not change.
 */
export function insertPointOnNearestEdge(
  points: readonly Vec2[],
  p: Vec2,
  mirror = false,
): { points: Vec2[]; index: number } {
  if (points.length === 0) return { points: [clampX(p, mirror)], index: 0 }
  if (points.length === 1) return { points: [...points, clampX(p, mirror)], index: 1 }
  const edges = mirror ? points.length - 1 : points.length
  let best = Infinity
  let bestEdge = 0
  let bestPoint: Vec2 = p
  for (let i = 0; i < edges; i++) {
    const a = points[i]!
    const b = points[(i + 1) % points.length]!
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const l2 = dx * dx + dy * dy
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
    const q: Vec2 = [a[0] + t * dx, a[1] + t * dy]
    const d = Math.hypot(p[0] - q[0], p[1] - q[1])
    if (d < best) {
      best = d
      bestEdge = i
      bestPoint = q
    }
  }
  const out = [...points]
  out.splice(bestEdge + 1, 0, clampX(bestPoint, mirror))
  return { points: out, index: bestEdge + 1 }
}

/** Remove a point; returns null when that would go below the minimum (see minPoints) or the index is invalid. */
export function removePoint(points: readonly Vec2[], index: number, mirror = false): Vec2[] | null {
  if (!Number.isInteger(index) || index < 0 || index >= points.length) return null
  if (points.length - 1 < minPoints(mirror)) return null
  return points.filter((_, i) => i !== index)
}

/**
 * Move a point. In mirror mode x is clamped to >= 0 and the first and last point (top and bottom center)
 * stay on the axis (x = 0).
 */
export function movePoint(points: readonly Vec2[], index: number, to: Vec2, mirror = false): Vec2[] {
  if (index < 0 || index >= points.length) return [...points]
  let q = clampX(to, mirror)
  if (mirror && (index === 0 || index === points.length - 1)) q = [0, q[1]]
  return points.map((p, i) => (i === index ? q : p))
}

/** True when no two non-adjacent edges of the closed polygon cross or touch, and it has >= 3 distinct points. */
export function isSimplePolygon(points: readonly Vec2[]): boolean {
  const pts = dedupe([...points])
  const n = pts.length
  if (n < 3) return false
  const orient = (a: Vec2, b: Vec2, c: Vec2) => {
    const v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    return Math.abs(v) < 1e-12 ? 0 : Math.sign(v)
  }
  const onSeg = (a: Vec2, b: Vec2, c: Vec2) =>
    Math.min(a[0], b[0]) <= c[0] && c[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= c[1] && c[1] <= Math.max(a[1], b[1])
  const intersects = (a: Vec2, b: Vec2, c: Vec2, d: Vec2) => {
    const o1 = orient(a, b, c)
    const o2 = orient(a, b, d)
    const o3 = orient(c, d, a)
    const o4 = orient(c, d, b)
    if (o1 !== o2 && o3 !== o4) return true
    return (o1 === 0 && onSeg(a, b, c)) || (o2 === 0 && onSeg(a, b, d)) || (o3 === 0 && onSeg(c, d, a)) || (o4 === 0 && onSeg(c, d, b))
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue
      if (intersects(pts[i]!, pts[(i + 1) % n]!, pts[j]!, pts[(j + 1) % n]!)) return false
    }
  }
  return true
}

/** isSimplePolygon on the resolved (mirrored, unrounded) outline of a shape. */
export function isCustomShapeSimple(shape: Pick<CustomShape, 'points' | 'mirror'>): boolean {
  return isSimplePolygon(resolveCustomShapeRaw(shape))
}
