import type { BoundingBox, DetailLine, Polygon, Vec2 } from './types'

/** Signed area. Positive for counter-clockwise polygons. */
export function signedArea(poly: readonly Vec2[]): number {
  let sum = 0
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]!
    const [x2, y2] = poly[(i + 1) % poly.length]!
    sum += x1 * y2 - x2 * y1
  }
  return sum / 2
}

export function ensureCCW(poly: Polygon): Polygon {
  return signedArea(poly) < 0 ? [...poly].reverse() : poly
}

/** Remove consecutive duplicate points (including last == first). */
export function dedupe(poly: Polygon, eps = 1e-9): Polygon {
  const out: Vec2[] = []
  for (const p of poly) {
    const last = out[out.length - 1]
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > eps) out.push(p)
  }
  while (out.length > 1 && Math.hypot(out[0]![0] - out[out.length - 1]![0], out[0]![1] - out[out.length - 1]![1]) <= eps) {
    out.pop()
  }
  return out
}

export function boundingBox(poly: readonly Vec2[]): BoundingBox {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of poly) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
}

/** Translate so the bounding box center is at the origin. */
export function centerPolygon(poly: Polygon): Polygon {
  const b = boundingBox(poly)
  const cx = (b.minX + b.maxX) / 2
  const cy = (b.minY + b.maxY) / 2
  return poly.map(([x, y]) => [x - cx, y - cy] as Vec2)
}

export function scalePolygon(poly: Polygon, factor: number): Polygon {
  return poly.map(([x, y]) => [x * factor, y * factor] as Vec2)
}

/** Uniformly scale to the given width (aspect ratio kept). */
export function scaleToWidth(poly: Polygon, width: number): Polygon {
  return scalePolygon(poly, width / boundingBox(poly).width)
}

/** Uniformly scale to the given height (aspect ratio kept). */
export function scaleToHeight(poly: Polygon, height: number): Polygon {
  return scalePolygon(poly, height / boundingBox(poly).height)
}

export interface NormalizeTarget {
  width?: number
  height?: number
}

/** Make CCW, scale uniformly to the target width or height (width wins), and center at the origin. */
export function normalizeOutline(poly: Polygon, target: NormalizeTarget = {}): Polygon {
  let result = ensureCCW(dedupe(poly))
  if (target.width !== undefined) result = scaleToWidth(result, target.width)
  else if (target.height !== undefined) result = scaleToHeight(result, target.height)
  return centerPolygon(result)
}

/** Mirror a polygon about the y-axis (x -> -x), keeping counter-clockwise winding. */
export function mirrorX(poly: Polygon): Polygon {
  return ensureCCW(poly.map(([x, y]) => [-x, y] as Vec2))
}

/** Mirror open detail lines about the y-axis (x -> -x). */
export function mirrorLinesX(lines: readonly DetailLine[]): DetailLine[] {
  return lines.map((l) => l.map(([x, y]) => [-x, y] as Vec2))
}
