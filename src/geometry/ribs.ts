import { DEFAULT_MODE_THRESHOLDS, DEFAULT_OFFSET_OPTIONS, DEFAULT_RIB_PARAMS, type ModeThresholds } from '../config/defaults'
import type { PrinterProfile } from '../config/printers'
import { buildCutter } from './cutter'
import { extrudeRegion, mergeMeshes } from './extrude'
import { offsetLargest } from './offset'
import { intersectRegions, offsetOpenLines, polygonRegion } from './region'
import type { DetailLine, CutterParams, Mesh, OffsetOptions, Polygon, Region, RibParams } from './types'
import type { ModeWarning } from './warnings'

export { DEFAULT_RIB_PARAMS }

/** The inner outline expanded so ribs reach `wallOverlap` mm into the cutter wall. */
function ribClipOutline(inner: Polygon, p: RibParams, options: OffsetOptions): Polygon {
  return offsetLargest(inner, p.clearance + p.wallOverlap, 'miter', options)
}

/**
 * Footprint of the detail ribs: every line offset to `ribWidth`, all unioned (so crossings give one
 * polygon, not overlapping shells) and clipped to the inner outline expanded by clearance + wallOverlap.
 */
export function computeRibRegion(
  inner: Polygon,
  lines: readonly DetailLine[],
  params: RibParams = DEFAULT_RIB_PARAMS,
  options: OffsetOptions = DEFAULT_OFFSET_OPTIONS,
): Region {
  const all = offsetOpenLines(lines, params.ribWidth, params.endType, options)
  if (all.length === 0) return []
  return intersectRegions(all, polygonRegion(ribClipOutline(inner, params, options)))
}

/**
 * Raised ribs for the cutter: z from 0 (bed level, the flange underside) up to `ribHeight`, which is
 * lower than the cutting edge (default height - 3 mm) so they imprint a line into the dough instead of
 * cutting through it. The ribs overlap the wall by `wallOverlap` to connect. Returns closed shells
 * (one per connected rib polygon); an empty mesh when no line lies inside the outline.
 */
export function buildRibs(
  inner: Polygon,
  lines: readonly DetailLine[],
  params: RibParams = DEFAULT_RIB_PARAMS,
  options: OffsetOptions = DEFAULT_OFFSET_OPTIONS,
): Mesh {
  if (!(params.ribHeight > 0)) throw new RangeError('ribHeight must be > 0')
  if (!(params.ribWidth > 0)) throw new RangeError('ribWidth must be > 0')
  return extrudeRegion(computeRibRegion(inner, lines, params, options), 0, params.ribHeight)
}

/**
 * Cutter plus detail ribs as one mesh: the unchanged buildCutter shell and the rib shells (which overlap
 * the wall; slicers merge them). The wall overlap is clamped to 90% of the wall thickness.
 */
export function buildCutterWithRibs(
  inner: Polygon,
  cutter: CutterParams,
  lines: readonly DetailLine[],
  ribs: RibParams = DEFAULT_RIB_PARAMS,
  options: OffsetOptions = DEFAULT_OFFSET_OPTIONS,
): Mesh {
  const base = buildCutter(inner, cutter, options)
  if (lines.length === 0) return base
  const params: RibParams = {
    ...ribs,
    clearance: cutter.clearance,
    wallOverlap: Math.min(ribs.wallOverlap, cutter.wall * 0.9),
  }
  return mergeMeshes([base, buildRibs(inner, lines, params, options)])
}

/** Rib warnings: too thin for the nozzle, too tall for the cutter, lines outside the outline. */
export function getRibWarnings(
  inner: Polygon,
  lines: readonly DetailLine[],
  params: RibParams,
  printer: PrinterProfile,
  cutterHeight?: number,
  thresholds: ModeThresholds = DEFAULT_MODE_THRESHOLDS,
  options: OffsetOptions = DEFAULT_OFFSET_OPTIONS,
): ModeWarning[] {
  const out: ModeWarning[] = []
  if (lines.length === 0) return out
  const minWidth = thresholds.minRibLines * printer.lineWidth
  if (params.ribWidth < minWidth - 1e-9) out.push({ code: 'ribTooThin', ribWidth: params.ribWidth, minWidth })
  if (cutterHeight !== undefined) {
    const maxHeight = cutterHeight - thresholds.minRibHeadroom
    if (params.ribHeight > maxHeight + 1e-9) out.push({ code: 'ribTooTall', ribHeight: params.ribHeight, maxHeight })
  }
  const outside = lines.filter((l) => computeRibRegion(inner, [l], params, options).length === 0).length
  if (outside > 0) out.push({ code: 'ribsOutside', outside, total: lines.length })
  return out
}
