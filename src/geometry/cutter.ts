import earcut from 'earcut'
import { DEFAULT_OFFSET_OPTIONS } from '../config/defaults'
import { offsetLargest } from './offset'
import { ensureCCW } from './outline'
import type { CutterParams, Mesh, OffsetOptions, Polygon } from './types'

/** Returns a list of problems with the parameters (empty when valid). */
export function validateCutterParams(p: CutterParams): string[] {
  const problems: string[] = []
  if (!(p.wall > 0)) problems.push('wall must be > 0')
  if (!(p.edge > 0 && p.edge <= p.wall)) problems.push('edge must be > 0 and <= wall')
  if (!(p.height > 0)) problems.push('height must be > 0')
  if (p.flangeThickness < 0 || p.flangeWidth < 0 || p.taper < 0) problems.push('flange and taper must be >= 0')
  if (p.flangeThickness + p.taper > p.height) problems.push('flangeThickness + taper must be <= height')
  if (!Number.isInteger(p.taperSlices) || p.taperSlices < 1) problems.push('taperSlices must be an integer >= 1')
  return problems
}

/** One stepped section of the outer surface: a contour extruded from z0 to z1. */
interface Section {
  outer: Polygon
  z0: number
  z1: number
}

/** Outer offsets (distance from the inner outline) and z ranges, bottom to top. */
function outerProfile(p: CutterParams): { offset: number; z0: number; z1: number }[] {
  const raw: { offset: number; z0: number; z1: number }[] = []
  const taperStart = p.height - p.taper
  const hasTaper = p.taper > 0 && p.edge < p.wall
  raw.push({ offset: p.wall + p.flangeWidth, z0: 0, z1: p.flangeThickness })
  raw.push({ offset: p.wall, z0: p.flangeThickness, z1: hasTaper ? taperStart : p.height })
  if (hasTaper) {
    const dz = p.taper / p.taperSlices
    for (let k = 1; k <= p.taperSlices; k++) {
      raw.push({
        offset: p.wall + ((p.edge - p.wall) * k) / p.taperSlices,
        z0: taperStart + (k - 1) * dz,
        z1: k === p.taperSlices ? p.height : taperStart + k * dz,
      })
    }
  }
  // Drop empty sections and merge neighbours with the same offset.
  const out: typeof raw = []
  for (const s of raw) {
    if (s.z1 - s.z0 < 1e-9) continue
    const last = out[out.length - 1]
    if (last && Math.abs(last.offset - s.offset) < 1e-9) last.z1 = s.z1
    else out.push({ ...s })
  }
  return out
}

class MeshBuilder {
  positions: number[] = []
  indices: number[] = []

  addRing(poly: Polygon, z: number): number[] {
    return poly.map(([x, y]) => this.positions.push(x, y, z) / 3 - 1)
  }

  /** Side wall between two rings of equal length. `outward` = normals point away from the polygon center. */
  addWall(bottom: number[], top: number[], outward: boolean): void {
    const n = bottom.length
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const a0 = bottom[i]!
      const b0 = bottom[j]!
      const a1 = top[i]!
      const b1 = top[j]!
      if (outward) this.indices.push(a0, b0, b1, a0, b1, a1)
      else this.indices.push(a0, b1, b0, a0, a1, b1)
    }
  }

  /** Flat annulus (polygon with one hole) with the normal pointing up or down. */
  addAnnulus(outer: number[], hole: number[], up: boolean): void {
    const ids = [...outer, ...hole]
    const flat: number[] = []
    for (const id of ids) flat.push(this.positions[id * 3]!, this.positions[id * 3 + 1]!)
    const tris = earcut(flat, [outer.length])
    // earcut winding is consistent, so use the summed area to decide whether to flip.
    let area2 = 0
    for (let t = 0; t < tris.length; t += 3) {
      const [a, b, c] = [tris[t]!, tris[t + 1]!, tris[t + 2]!]
      area2 +=
        (flat[b * 2]! - flat[a * 2]!) * (flat[c * 2 + 1]! - flat[a * 2 + 1]!) -
        (flat[c * 2]! - flat[a * 2]!) * (flat[b * 2 + 1]! - flat[a * 2 + 1]!)
    }
    const flip = up ? area2 < 0 : area2 > 0
    for (let t = 0; t < tris.length; t += 3) {
      const a = ids[tris[t]!]!
      const b = ids[tris[t + 1]!]!
      const c = ids[tris[t + 2]!]!
      if (flip) this.indices.push(a, c, b)
      else this.indices.push(a, b, c)
    }
  }
}

/**
 * Build a closed, watertight cookie cutter mesh around the outline `inner` (mm).
 *
 * The inner surface is straight; the outer surface is a stepped profile: flange (z 0..flangeThickness),
 * wall, then `taperSlices` steps shrinking from `wall` to `edge`. Clearance is added to `inner` first.
 * Throws if the parameters are invalid (see validateCutterParams) or an offset removes the shape.
 */
export function buildCutter(
  inner: Polygon,
  params: CutterParams,
  offsetOptions: OffsetOptions = DEFAULT_OFFSET_OPTIONS,
): Mesh {
  const problems = validateCutterParams(params)
  if (problems.length > 0) throw new RangeError(`Invalid cutter parameters: ${problems.join('; ')}`)

  const base = params.clearance === 0 ? ensureCCW(inner) : offsetLargest(inner, params.clearance, 'miter', offsetOptions)
  const sections: Section[] = outerProfile(params).map((s) => ({
    outer: offsetLargest(base, s.offset, 'miter', offsetOptions),
    z0: s.z0,
    z1: s.z1,
  }))

  const mb = new MeshBuilder()
  const innerBottom = mb.addRing(base, 0)
  const innerTop = mb.addRing(base, params.height)

  // Inner surface: one straight wall, normals pointing into the opening.
  mb.addWall(innerBottom, innerTop, false)

  let previousTop: number[] | null = null
  for (const s of sections) {
    const bottom = mb.addRing(s.outer, s.z0)
    const top = mb.addRing(s.outer, s.z1)
    if (previousTop) mb.addAnnulus(previousTop, bottom, true) // step between sections, faces up
    else mb.addAnnulus(bottom, innerBottom, false) // underside, faces down
    mb.addWall(bottom, top, true)
    previousTop = top
  }
  mb.addAnnulus(previousTop!, innerTop, true) // top of the cutting edge

  return { positions: new Float32Array(mb.positions), indices: new Uint32Array(mb.indices) }
}
