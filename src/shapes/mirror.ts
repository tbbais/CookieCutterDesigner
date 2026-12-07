import { dedupe, signedArea } from '../geometry/outline'
import type { Vec2 } from '../geometry/types'
import { resolveCustomShapeRaw } from './customShape'

const EPS = 1e-9

/** Mirror off: the full outline as editable points (the half plus its reflection). */
export function halfToFull(half: readonly Vec2[]): Vec2[] {
  return resolveCustomShapeRaw({ points: [...half], mirror: true }).map((p) => [p[0], p[1]] as Vec2)
}

/**
 * Mirror on: keep the part of a full outline with x >= 0 and return it as a half, from the top
 * center to the bottom center (clockwise). Where the outline crosses the y-axis, crossing points are added.
 */
export function fullToHalf(full: readonly Vec2[]): Vec2[] {
  let poly = dedupe(full.map((p) => [p[0], p[1]] as Vec2))
  if (poly.length < 3) return [[0, 1], [1, 0], [0, -1]]
  if (signedArea(poly) > 0) poly = [...poly].reverse() // clockwise

  // Clip against x >= 0 (Sutherland-Hodgman).
  const clipped: Vec2[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!
    const b = poly[(i + 1) % poly.length]!
    const aIn = a[0] >= -EPS
    const bIn = b[0] >= -EPS
    if (aIn) clipped.push([Math.max(0, a[0]), a[1]])
    if (aIn !== bIn) {
      const t = (0 - a[0]) / (b[0] - a[0])
      clipped.push([0, a[1] + t * (b[1] - a[1])])
    }
  }
  const poly2 = dedupe(clipped)
  const onAxis = (p: Vec2) => Math.abs(p[0]) < EPS
  let top = -1
  poly2.forEach((p, i) => {
    if (onAxis(p) && (top < 0 || p[1] > poly2[top]![1])) top = i
  })
  if (top >= 0) {
    const chain: Vec2[] = [poly2[top]!]
    for (let k = 1; k < poly2.length; k++) {
      const p = poly2[(top + k) % poly2.length]!
      chain.push(p)
      if (onAxis(p)) break
    }
    if (chain.length >= 2 && onAxis(chain[chain.length - 1]!)) return chain
  }

  // No usable axis crossings (for example the shape lies right of the axis): go clockwise from the
  // topmost to the bottommost vertex and snap both ends to the axis.
  let hi = 0
  let lo = 0
  poly.forEach((p, i) => {
    if (p[1] > poly[hi]![1]) hi = i
    if (p[1] < poly[lo]![1]) lo = i
  })
  const chain: Vec2[] = []
  for (let k = 0; ; k++) {
    const i = (hi + k) % poly.length
    const p = poly[i]!
    chain.push([Math.max(0, p[0]), p[1]])
    if (i === lo) break
  }
  if (chain.length < 2) return [[0, 1], [1, 0], [0, -1]]
  chain[0] = [0, chain[0]![1]]
  chain[chain.length - 1] = [0, chain[chain.length - 1]![1]]
  return chain
}
