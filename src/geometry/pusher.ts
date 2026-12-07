import {
  DEFAULT_MODE_THRESHOLDS,
  DEFAULT_OFFSET_OPTIONS,
  DEFAULT_PUSHER_PARAMS,
  type ModeThresholds,
} from '../config/defaults'
import { extrudeRegion, mergeMeshes } from './extrude'
import { offsetLargest } from './offset'
import { boundingBox, signedArea } from './outline'
import { circlePolygon, differenceRegions, intersectRegions, offsetRegion, polygonRegion, regionArea } from './region'
import { computeRibRegion } from './ribs'
import type { DetailLine, ExPolygon, Mesh, OffsetOptions, Polygon, PusherParams, Region, RibParams } from './types'
import { estimateMinFeatureWidth, type ModeWarning } from './warnings'

export { DEFAULT_PUSHER_PARAMS }

export interface PusherRibs {
  lines: DetailLine[]
  /** The same rib parameters that were used for the cutter (width, clearance, wall overlap). */
  params: RibParams
}

export interface PusherResult {
  /** Plate (z 0..thickness, flat side on the bed) plus handle shell(s) overlapping the plate. */
  mesh: Mesh
  /** The plate footprint after gap and rib slots (one ExPolygon per piece). */
  plate: Region
  /** Number of separate plate pieces (> 1 means the slots split the plate). */
  pieces: number
  /** Handle diameter actually used (0 = no handle). */
  handleDiameter: number
  handleCenter: [number, number] | null
  warnings: ModeWarning[]
}

export function validatePusherParams(p: PusherParams): string[] {
  const problems: string[] = []
  if (!(p.thickness > 0)) problems.push('thickness must be > 0')
  if (p.gap < 0 || p.clearance < 0) problems.push('gap and clearance must be >= 0')
  if (p.handleDiameter < 0 || p.handleHeight < 0) problems.push('handle size must be >= 0')
  if (!(p.handleFit > 0 && p.handleFit <= 1)) problems.push('handleFit must be in (0, 1]')
  return problems
}

function distToRing(x: number, y: number, ring: Polygon): number {
  let best = Infinity
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i]!
    const [bx, by] = ring[(i + 1) % ring.length]!
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2))
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)))
  }
  return best
}

function inRing(x: number, y: number, ring: Polygon): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!
    const [xj, yj] = ring[j]!
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** Signed distance to the polygon boundary (positive inside the material). */
function depthInside(x: number, y: number, p: ExPolygon): number {
  if (!inRing(x, y, p.outer) || p.holes.some((h) => inRing(x, y, h))) return -1
  return Math.min(distToRing(x, y, p.outer), ...p.holes.map((h) => distToRing(x, y, h)))
}

/** Centre and radius of (approximately) the largest inscribed circle, by a refining grid search. */
export function largestInscribedCircle(p: ExPolygon): { x: number; y: number; r: number } {
  const box = boundingBox(p.outer)
  let best = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, r: 0 }
  let half = Math.max(box.width, box.height) / 2
  let cx = best.x
  let cy = best.y
  const N = 24
  for (let pass = 0; pass < 6; pass++) {
    const step = (2 * half) / N
    for (let i = 0; i <= N; i++) {
      for (let j = 0; j <= N; j++) {
        const x = cx - half + i * step
        const y = cy - half + j * step
        const d = depthInside(x, y, p)
        if (d > best.r) best = { x, y, r: d }
      }
    }
    cx = best.x
    cy = best.y
    half = step * 1.5
  }
  return best
}

/**
 * Build the pusher: a plate that slides into the cutter and a handle on top (z up, plate flat on the bed).
 *
 * The cutter opening is inner + cutter clearance; the plate is that opening shrunk by `gap` (default 0.4 mm),
 * thickness `thickness`. If the cutter has detail ribs (pass `ribs`), the rib footprint grown by `gap` is
 * cut out of the plate as slots so the plate can slide down past the ribs.
 * The handle is a cylinder (diameter `handleDiameter`, height `handleHeight`, standing on the plate) centred on the
 * largest inscribed circle of the biggest plate piece; its diameter shrinks to `handleFit` x the
 * inscribed diameter when the plate is small. Its footprint is clipped to the plate and the shell starts
 * half way into the plate (overlapping shell, slicers merge it), so it never hangs over a slot.
 */
export function buildPusher(
  inner: Polygon,
  params: PusherParams = DEFAULT_PUSHER_PARAMS,
  ribs?: PusherRibs,
  thresholds: ModeThresholds = DEFAULT_MODE_THRESHOLDS,
  options: OffsetOptions = DEFAULT_OFFSET_OPTIONS,
): PusherResult {
  const problems = validatePusherParams(params)
  if (problems.length > 0) throw new RangeError(`Invalid pusher parameters: ${problems.join('; ')}`)
  const warnings: ModeWarning[] = []

  // Opening of the cutter shrunk by the gap. May vanish for tiny shapes.
  const delta = params.clearance - params.gap
  let plate: Region
  try {
    plate = polygonRegion(delta === 0 ? inner : offsetLargest(inner, delta, 'miter', options))
  } catch {
    plate = []
  }
  if (ribs && ribs.lines.length > 0 && plate.length > 0) {
    const ribRegion = computeRibRegion(inner, ribs.lines, { ...ribs.params, clearance: params.clearance }, options)
    if (ribRegion.length > 0) plate = differenceRegions(plate, offsetRegion(ribRegion, params.gap, 'round', options))
  }
  plate = plate.filter((p) => regionArea([p]) >= thresholds.minPusherPieceArea)

  if (plate.length === 0) {
    warnings.push({ code: 'pusherTooSmall', inscribedDiameter: 0, minDiameter: thresholds.minHandleDiameter })
    return { mesh: { positions: new Float32Array(0), indices: new Uint32Array(0) }, plate, pieces: 0, handleDiameter: 0, handleCenter: null, warnings }
  }
  if (plate.length > 1) warnings.push({ code: 'pusherSplit', pieces: plate.length })

  const thin = plate
    .map((p) => estimateMinFeatureWidth(p.outer, thresholds.minPusherFeature, 0.15, options))
    .filter((w): w is number => w !== null)
  if (thin.length > 0) warnings.push({ code: 'pusherThin', width: Math.min(...thin), threshold: thresholds.minPusherFeature })

  const shells: Mesh[] = [extrudeRegion(plate, 0, params.thickness)]

  // Handle on the largest piece.
  const main = plate.reduce((a, b) => (Math.abs(signedArea(b.outer)) > Math.abs(signedArea(a.outer)) ? b : a))
  const c = largestInscribedCircle(main)
  const diameter = Math.min(params.handleDiameter, 2 * c.r * params.handleFit)
  let handleDiameter = 0
  let handleCenter: [number, number] | null = null
  if (params.handleDiameter > 0 && params.handleHeight > 0 && diameter > 0.5) {
    const footprint = intersectRegions(polygonRegion(circlePolygon(c.x, c.y, diameter / 2, 48)), plate)
    if (footprint.length > 0) {
      shells.push(extrudeRegion(footprint, params.thickness / 2, params.thickness + params.handleHeight))
      handleDiameter = diameter
      handleCenter = [c.x, c.y]
    }
  }
  if (params.handleDiameter > 0 && params.handleHeight > 0) {
    if (diameter < thresholds.minHandleDiameter - 1e-9) {
      warnings.push({ code: 'pusherTooSmall', inscribedDiameter: 2 * c.r, minDiameter: thresholds.minHandleDiameter })
    } else if (diameter < params.handleDiameter - 1e-9) {
      warnings.push({ code: 'pusherHandleShrunk', requested: params.handleDiameter, actual: diameter })
    }
  }

  return { mesh: mergeMeshes(shells), plate, pieces: plate.length, handleDiameter, handleCenter, warnings }
}
