import earcut from 'earcut'
import type { ExPolygon, Mesh, Polygon, Region } from './types'

/**
 * Mesh builder that welds vertices with identical coordinates (rounded to 0.1 um), so faces that
 * are built separately (walls, caps, ledges) share indices and the result is watertight.
 */
export class SolidBuilder {
  positions: number[] = []
  indices: number[] = []
  private cache = new Map<string, number>()

  vertex(x: number, y: number, z: number): number {
    const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`
    let id = this.cache.get(key)
    if (id === undefined) {
      id = this.positions.push(x, y, z) / 3 - 1
      this.cache.set(key, id)
    }
    return id
  }

  /**
   * Vertical wall along a ring between z0 and z1. Outer rings are counter-clockwise and holes clockwise,
   * so with `outward` the normals point away from the material; without it they point into it.
   */
  wall(ring: Polygon, z0: number, z1: number, outward: boolean): void {
    const n = ring.length
    for (let i = 0; i < n; i++) {
      const [ax, ay] = ring[i]!
      const [bx, by] = ring[(i + 1) % n]!
      const a0 = this.vertex(ax, ay, z0)
      const b0 = this.vertex(bx, by, z0)
      const a1 = this.vertex(ax, ay, z1)
      const b1 = this.vertex(bx, by, z1)
      if (outward) this.indices.push(a0, b0, b1, a0, b1, a1)
      else this.indices.push(a0, b1, b0, a0, a1, b1)
    }
  }

  /** Walls for every ring of a polygon with holes. */
  walls(poly: ExPolygon, z0: number, z1: number, outward: boolean): void {
    this.wall(poly.outer, z0, z1, outward)
    for (const h of poly.holes) this.wall(h, z0, z1, outward)
  }

  /** Flat cap (polygon with holes) at height z; the normal points up or down. */
  cap(poly: ExPolygon, z: number, up: boolean): void {
    const rings = [poly.outer, ...poly.holes]
    const flat: number[] = []
    const ids: number[] = []
    const holeStarts: number[] = []
    for (const ring of rings) {
      if (ring !== poly.outer) holeStarts.push(ids.length)
      for (const [x, y] of ring) {
        flat.push(x, y)
        ids.push(this.vertex(x, y, z))
      }
    }
    const tris = earcut(flat, holeStarts)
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

  caps(region: Region, z: number, up: boolean): void {
    for (const p of region) this.cap(p, z, up)
  }

  build(): Mesh {
    return { positions: new Float32Array(this.positions), indices: new Uint32Array(this.indices) }
  }
}

/**
 * Extrude a region (polygons with holes, e.g. a clipper result) into a watertight solid between
 * z0 and z1. Every polygon of the region becomes its own closed shell. An empty region gives an empty mesh.
 */
export function extrudeRegion(region: Region, z0: number, z1: number): Mesh {
  if (!(z1 > z0)) throw new RangeError('extrudeRegion: z1 must be greater than z0')
  const sb = new SolidBuilder()
  for (const p of region) {
    sb.walls(p, z0, z1, true)
    sb.cap(p, z0, false)
    sb.cap(p, z1, true)
  }
  return sb.build()
}

/** Concatenate meshes as separate shells (indices are shifted; no vertices are shared). */
export function mergeMeshes(meshes: readonly Mesh[]): Mesh {
  const positions: number[] = []
  const indices: number[] = []
  for (const m of meshes) {
    const offset = positions.length / 3
    for (let i = 0; i < m.positions.length; i++) positions.push(m.positions[i]!)
    for (let i = 0; i < m.indices.length; i++) indices.push(m.indices[i]! + offset)
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) }
}
