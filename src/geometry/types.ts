/** A point in millimetres. x to the right, y up. */
export type Vec2 = readonly [number, number]

/** A closed polygon (last point is NOT repeated), counter-clockwise, in mm. */
export type Polygon = Vec2[]

/** Indexed triangle mesh. Counter-clockwise triangles face outward. */
export interface Mesh {
  /** x, y, z triples in mm. z is up (flange on the bed at z = 0). */
  positions: Float32Array | number[]
  /** Triangle vertex indices, three per triangle. */
  indices: Uint32Array | number[]
}

export interface BoundingBox {
  minX: number
  minY: number
  maxX: number
  maxY: number
  width: number
  height: number
}

export interface CutterParams {
  /** Wall thickness in mm. */
  wall: number
  /** Wall thickness at the cutting edge (top) in mm. */
  edge: number
  /** Total height in mm, including flange. */
  height: number
  /** Flange thickness (z extent of the flange) in mm. */
  flangeThickness: number
  /** Flange width beyond the outer wall in mm. */
  flangeWidth: number
  /** Height of the tapered cutting edge in mm. */
  taper: number
  /** Number of stepped slices in the taper. */
  taperSlices: number
  /** Extra room added to the inner outline in mm. */
  clearance: number
}

export interface OffsetOptions {
  /** Miter limit as a multiple of the offset distance. */
  miterLimit: number
  /** Max deviation of round joins from a true arc, in mm. */
  arcTolerance: number
  /** Result points closer together than this (mm) are merged; removes micro-segments that cause miter spikes. */
  cleanDistance: number
}
