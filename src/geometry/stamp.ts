import {
  DEFAULT_MODE_THRESHOLDS,
  DEFAULT_OFFSET_OPTIONS,
  DEFAULT_STAMP_PARAMS,
  type ModeThresholds,
} from '../config/defaults'
import type { PrinterProfile } from '../config/printers'
import { SolidBuilder } from './extrude'
import { offsetLargest } from './offset'
import { boundingBox } from './outline'
import {
  circlePolygon,
  differenceRegions,
  intersectRegions,
  offsetOpenLines,
  offsetRegion,
  polygonRegion,
  roundedRect,
  unionRegions,
} from './region'
import type { DetailLine, Mesh, OffsetOptions, Polygon, Region, RibParams, StampParams } from './types'
import type { ModeWarning } from './warnings'

export { DEFAULT_STAMP_PARAMS }

export interface StampRibs {
  lines: DetailLine[]
  params: RibParams
}

export interface StampResult {
  mesh: Mesh
  /** Effective block size (grown when the shape needs more margin than requested). */
  blockWidth: number
  blockDepth: number
  blockHeight: number
  /** Number of stepped slices of the cavity wall. */
  slices: number
  /** Cavity outline offset from the inner outline at the floor and at the top surface, in mm. */
  floorOffset: number
  topOffset: number
  /** Cavity floor height above the bed (z) in mm. */
  floorZ: number
  /** Warnings that do not depend on the printer; see getStampBedWarnings for the bed check. */
  warnings: ModeWarning[]
}

export function validateStampParams(p: StampParams): string[] {
  const problems: string[] = []
  if (!(p.blockWidth > 0 && p.blockDepth > 0 && p.blockHeight > 0)) problems.push('block size must be > 0')
  if (p.cornerRadius < 0 || p.minMargin < 0 || p.notchRadius < 0 || p.draftPerMm < 0) problems.push('radius, margin and draft must be >= 0')
  if (!(p.cavityDepth > 0 && p.cavityDepth < p.blockHeight)) problems.push('cavityDepth must be > 0 and < blockHeight')
  if (!(p.clearance >= 0)) problems.push('clearance must be >= 0')
  if (!(p.sliceHeight > 0)) problems.push('sliceHeight must be > 0')
  if (!(p.ribHeight > 0)) problems.push('ribHeight must be > 0')
  return problems
}

function distToPolygon(x: number, y: number, poly: Polygon): number {
  let best = Infinity
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i]!
    const [bx, by] = poly[(i + 1) % poly.length]!
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2))
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)))
  }
  return best
}

/**
 * Build a stamp (press mold): a rounded block with a cavity in the shape of `inner` (mm), cavity opening
 * at the top surface (z = blockHeight), block bottom on the bed (z = 0).
 *
 * Cavity: `cavityDepth` deep, built from stacked slices of `sliceHeight`. Slice k (0 = bottom) is the
 * inner outline offset by clearance + draftPerMm * sliceHeight * (k + 1), so the cavity is widest at the
 * top surface (clearance + draftPerMm * cavityDepth) and small annular ledges step between slices.
 * The block is centred on the shape and grows (see blockWidth/blockDepth of the result) so at least
 * `minMargin` of material surrounds the inner outline. Two half-round grip notches of `notchRadius` are cut
 * out of the left and right sides over the full height.
 *
 * The result is ONE closed shell (bottom, outer walls, top = outline minus cavity opening, stepped cavity
 * walls, floor). Detail `ribs` (optional) are merged into the same shell as islands raised by
 * `params.ribHeight` on the cavity floor; they press grooves into the clay. They stop `stampRibInset`
 * (0.05 mm) short of the cavity wall to keep the floor topology clean.
 */
export function buildStamp(
  inner: Polygon,
  params: StampParams = DEFAULT_STAMP_PARAMS,
  ribs?: StampRibs,
  thresholds: ModeThresholds = DEFAULT_MODE_THRESHOLDS,
  options: OffsetOptions = DEFAULT_OFFSET_OPTIONS,
): StampResult {
  const problems = validateStampParams(params)
  if (problems.length > 0) throw new RangeError(`Invalid stamp parameters: ${problems.join('; ')}`)
  const warnings: ModeWarning[] = []

  const box = boundingBox(inner)
  const cx = (box.minX + box.maxX) / 2
  const cy = (box.minY + box.maxY) / 2
  const blockWidth = Math.max(params.blockWidth, box.width + 2 * params.minMargin)
  const blockDepth = Math.max(params.blockDepth, box.height + 2 * params.minMargin)
  if (blockWidth > params.blockWidth + 1e-9 || blockDepth > params.blockDepth + 1e-9) {
    warnings.push({
      code: 'stampBlockGrown',
      requestedWidth: params.blockWidth,
      requestedDepth: params.blockDepth,
      blockWidth,
      blockDepth,
    })
  }

  // Block outline minus the two notches (left and right edge midpoints), normalised by clipper.
  let block: Region = polygonRegion(roundedRect(cx, cy, blockWidth, blockDepth, params.cornerRadius))
  if (params.notchRadius > 0) {
    const cut: Region = [-1, 1].flatMap((s) => polygonRegion(circlePolygon(cx + (s * blockWidth) / 2, cy, params.notchRadius, 64)))
    block = differenceRegions(block, cut)
  }

  // Cavity slices.
  const n = Math.max(1, Math.ceil(params.cavityDepth / params.sliceHeight - 1e-9))
  const dz = params.cavityDepth / n
  const growth = params.draftPerMm * dz
  const count = growth < 1e-6 ? 1 : n
  const offsets = Array.from({ length: count }, (_, k) =>
    params.clearance + (count === 1 ? params.draftPerMm * params.cavityDepth : growth * (k + 1)),
  )
  const cavities: Region[] = offsets.map((o) => unionRegions(polygonRegion(offsetLargest(inner, o, 'miter', options))))
  const floorZ = params.blockHeight - params.cavityDepth
  const zs = Array.from({ length: count + 1 }, (_, k) => floorZ + (params.cavityDepth * k) / count)
  const top = cavities[count - 1]!

  // Detail ribs on the floor.
  let ribRegion: Region = []
  if (ribs && ribs.lines.length > 0) {
    const lines = offsetOpenLines(ribs.lines, ribs.params.ribWidth, ribs.params.endType, options)
    ribRegion = intersectRegions(lines, offsetRegion(cavities[0]!, -thresholds.stampRibInset, 'miter', options))
  }

  const sb = new SolidBuilder()
  for (const p of block) {
    sb.walls(p, 0, params.blockHeight, true)
    sb.cap(p, 0, false)
  }
  sb.caps(differenceRegions(block, top), params.blockHeight, true)
  cavities.forEach((c, k) => {
    for (const p of c) sb.walls(p, zs[k]!, zs[k + 1]!, false)
    if (k + 1 < count) sb.caps(differenceRegions(cavities[k + 1]!, c), zs[k + 1]!, true)
  })
  sb.caps(ribRegion.length > 0 ? differenceRegions(cavities[0]!, ribRegion) : cavities[0]!, floorZ, true)
  for (const p of ribRegion) {
    sb.walls(p, floorZ, floorZ + params.ribHeight, true)
    sb.cap(p, floorZ + params.ribHeight, true)
  }

  // Warnings.
  if (params.cavityDepth < thresholds.minCavityDepth - 1e-9) {
    warnings.push({ code: 'cavityTooShallow', depth: params.cavityDepth, minDepth: thresholds.minCavityDepth })
  }
  const floor = params.blockHeight - params.cavityDepth
  if (floor < thresholds.minStampFloor - 1e-9) warnings.push({ code: 'stampFloorThin', floor, minFloor: thresholds.minStampFloor })
  if (params.notchRadius > 0) {
    const opening = top.reduce((a, b) => (a.outer.length >= b.outer.length ? a : b)).outer
    const wall = Math.min(
      ...[-1, 1].map((s) => distToPolygon(cx + (s * blockWidth) / 2, cy, opening) - params.notchRadius),
    )
    if (wall < thresholds.minNotchWall - 1e-9) warnings.push({ code: 'stampNotchThin', wall: Math.max(0, wall), minWall: thresholds.minNotchWall })
  }

  return {
    mesh: sb.build(),
    blockWidth,
    blockDepth,
    blockHeight: params.blockHeight,
    slices: count,
    floorOffset: offsets[0]!,
    topOffset: offsets[count - 1]!,
    floorZ,
    warnings,
  }
}

/** Bed warnings for the stamp block (either orientation fits). */
export function getStampBedWarnings(
  result: Pick<StampResult, 'blockWidth' | 'blockDepth' | 'blockHeight'>,
  printer: PrinterProfile,
): ModeWarning[] {
  const { blockWidth: w, blockDepth: d } = result
  const fits = (w <= printer.bedX && d <= printer.bedY) || (w <= printer.bedY && d <= printer.bedX)
  return fits ? [] : [{ code: 'stampExceedsBed', blockWidth: w, blockDepth: d, bedX: printer.bedX, bedY: printer.bedY }]
}
