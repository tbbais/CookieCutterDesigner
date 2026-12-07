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

/** A polygon with holes. `outer` is counter-clockwise, `holes` are clockwise. */
export interface ExPolygon {
  outer: Polygon
  holes: Polygon[]
}

/** A set of disjoint polygons with holes (the result of clipper boolean operations). */
export type Region = ExPolygon[]

/** An open polyline in the same mm space as the scaled inner outline (used for detail ribs). */
export type DetailLine = Vec2[]

export interface RibParams {
  /** Rib width in mm (2 extrusion lines by default). */
  ribWidth: number
  /** Rib height in mm, measured from the bed (z = 0) in the cutter. Keep it below the cutting edge. */
  ribHeight: number
  /** How far (mm) ribs reach past the inner wall surface into the wall so they connect. Must be < wall. */
  wallOverlap: number
  /** Cutter clearance (mm): the wall surface lies at inner + clearance. Set by buildCutterWithRibs. */
  clearance: number
  /** End caps of the open lines. */
  endType: 'round' | 'square'
}

export interface StampParams {
  blockWidth: number
  blockDepth: number
  blockHeight: number
  /** Corner radius of the block in plan view (mm). */
  cornerRadius: number
  /** Minimum block material around the (unscaled-clearance) inner outline in mm; the block grows to keep it. */
  minMargin: number
  cavityDepth: number
  /** Gap between the clay shape and the cavity at the bottom of the cavity, in mm. */
  clearance: number
  /** Cavity wall draft: extra offset (mm) per mm of depth. 0.06 mm per 0.5 mm depth = 0.12. */
  draftPerMm: number
  /** Height of one stepped slice of the cavity wall in mm. */
  sliceHeight: number
  /** Radius of the two half-round grip notches (left and right). 0 disables them. */
  notchRadius: number
  /** Height (mm) of the raised detail ribs on the cavity floor (they press grooves into the clay). */
  ribHeight: number
}

export interface PusherParams {
  /** Plate thickness in mm. */
  thickness: number
  /** Gap between the plate and the cutter's inner wall in mm. */
  gap: number
  /** Cutter clearance in mm (the cutter opening is inner + clearance). */
  clearance: number
  /** Handle (cylinder) diameter in mm; shrinks to fit inside the plate. */
  handleDiameter: number
  handleHeight: number
  /** Handle may use at most this fraction of the plate's inscribed circle diameter. */
  handleFit: number
}
