import type { Mesh, Polygon, Vec2 } from '../src/geometry/types'

export interface MeshReport {
  triangles: number
  /** Directed edges that do not have exactly one opposite partner. */
  badEdges: number
  /** Signed volume; positive when triangles face outward. */
  volume: number
  min: [number, number, number]
  max: [number, number, number]
}

export function analyzeMesh(mesh: Mesh): MeshReport {
  const { positions: p, indices } = mesh
  const directed = new Map<string, number>()
  const key = (a: number, b: number) => `${a}>${b}`
  let volume = 0
  for (let t = 0; t < indices.length; t += 3) {
    const tri = [indices[t]!, indices[t + 1]!, indices[t + 2]!]
    for (let e = 0; e < 3; e++) {
      const k = key(tri[e]!, tri[(e + 1) % 3]!)
      directed.set(k, (directed.get(k) ?? 0) + 1)
    }
    const [a, b, c] = tri.map((i) => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!]) as [number[], number[], number[]]
    volume +=
      (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) - a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) / 6
  }
  let badEdges = 0
  for (const [k, count] of directed) {
    const [a, b] = k.split('>')
    if (count !== 1 || directed.get(key(Number(b), Number(a))) !== 1) badEdges++
  }
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) {
    for (let d = 0; d < 3; d++) {
      min[d] = Math.min(min[d]!, p[i + d]!)
      max[d] = Math.max(max[d]!, p[i + d]!)
    }
  }
  return { triangles: indices.length / 3, badEdges, volume, min, max }
}

export function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2))
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

export function distToPolygon(p: Vec2, poly: Polygon): number {
  let best = Infinity
  for (let i = 0; i < poly.length; i++) best = Math.min(best, distToSegment(p, poly[i]!, poly[(i + 1) % poly.length]!))
  return best
}

/** Evenly spaced samples along the polygon boundary (including the vertices). */
export function samplePolygon(poly: Polygon, step: number): Vec2[] {
  const out: Vec2[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!
    const b = poly[(i + 1) % poly.length]!
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step))
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])
  }
  return out
}

function distToLine(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  return Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / Math.hypot(dx, dy)
}

/**
 * Candidate wall thicknesses at an outer point p: the distance to the closest inner edge, measured
 * perpendicular to that edge (the foot of the perpendicular must lie on the edge, with a 1% margin).
 * At a mitered convex tip the foot lies outside both adjacent edges and the Euclidean distance to the
 * inner polygon is larger than the wall by design; then the distances to the two adjacent edge
 * lines are returned instead (a wedge sample lies on one of the two offset lines) and `viaTip` is true.
 */
export function wallDistances(p: Vec2, inner: Polygon): { distances: number[]; viaTip: boolean } {
  let euclid = Infinity
  let euclidVertex = 0
  let perp = Infinity
  for (let i = 0; i < inner.length; i++) {
    const a = inner[i]!
    const b = inner[(i + 1) % inner.length]!
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len2 = dx * dx + dy * dy || 1
    const tRaw = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2
    const t = Math.max(0, Math.min(1, tRaw))
    const d = Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
    if (d < euclid) {
      euclid = d
      euclidVertex = t < 0.5 ? i : (i + 1) % inner.length
    }
    if (tRaw >= -0.01 && tRaw <= 1.01) perp = Math.min(perp, Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / Math.sqrt(len2))
  }
  if (perp <= euclid + 1e-3) return { distances: [perp], viaTip: false }
  const prev = inner[(euclidVertex + inner.length - 1) % inner.length]!
  const cur = inner[euclidVertex]!
  const next = inner[(euclidVertex + 1) % inner.length]!
  return { distances: [distToLine(p, prev, cur), distToLine(p, cur, next)], viaTip: true }
}

/** Smallest |candidate - expected| over all candidates and expected values. */
export function wallError(p: Vec2, inner: Polygon, expected: number[]): { error: number; viaTip: boolean } {
  const { distances, viaTip } = wallDistances(p, inner)
  return { error: Math.min(...distances.flatMap((d) => expected.map((e) => Math.abs(d - e)))), viaTip }
}
