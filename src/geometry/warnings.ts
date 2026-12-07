import { DEFAULT_OFFSET_OPTIONS, DEFAULT_WARNING_THRESHOLDS, type WarningThresholds } from '../config/defaults'
import type { PrinterProfile } from '../config/printers'
import { offsetPolygon } from './offset'
import { boundingBox, signedArea } from './outline'
import type { CutterParams, OffsetOptions, Polygon } from './types'

/** Facts about the (already scaled) inner outline that warnings depend on. */
export interface OutlineInfo {
  width: number
  height: number
  /**
   * Estimated width (mm) of the narrowest feature, or null when nothing narrower than
   * the threshold was found. See estimateMinFeatureWidth.
   */
  minFeatureWidth: number | null
}

/** Machine readable warnings. The UI turns these into text. */
export type Warning =
  | { code: 'wallTooThin'; wall: number; minWall: number }
  | { code: 'wallNotMultiple'; wall: number; lineWidth: number; suggestions: [number, number] }
  | { code: 'featureTooNarrow'; width: number; threshold: number }
  | { code: 'heightTooHigh'; height: number; threshold: number }
  | { code: 'exceedsBed'; footprintX: number; footprintY: number; bedX: number; bedY: number }
  | { code: 'exceedsBedHeight'; height: number; bedZ: number }

/** Area (mm2) removed from the polygon by a morphological opening with a round disc of diameter w. */
function areaLostByOpening(poly: Polygon, w: number, options: OffsetOptions): number {
  const eroded = offsetPolygon(poly, -w / 2, 'round', options)
  let kept = 0
  for (const ring of eroded) {
    for (const grown of offsetPolygon(ring, w / 2, 'round', options)) kept += signedArea(grown)
  }
  return Math.max(0, signedArea(poly) - kept)
}

/**
 * Heuristic for the narrowest feature of a polygon: a feature narrower than w disappears when the
 * polygon is eroded by w/2 and grown back (opening). The area that disappears is measured, and
 * w is the smallest value for which more than `minArea` mm2 disappears (found by bisection).
 * Returns null when that is not the case for any w up to `threshold`.
 * Note: every sharp convex corner loses a little area, so very sharp tips count as narrow, which
 * is intended (ear tips); `minArea` ignores tiny rounding noise.
 */
export function estimateMinFeatureWidth(
  poly: Polygon,
  threshold: number,
  minArea: number,
  options: OffsetOptions = DEFAULT_OFFSET_OPTIONS,
): number | null {
  if (areaLostByOpening(poly, threshold, options) <= minArea) return null
  let lo = 0
  let hi = threshold
  for (let i = 0; i < 10; i++) {
    const mid = (lo + hi) / 2
    if (areaLostByOpening(poly, mid, options) > minArea) hi = mid
    else lo = mid
  }
  return hi
}

export function analyzeOutline(
  poly: Polygon,
  thresholds: WarningThresholds = DEFAULT_WARNING_THRESHOLDS,
  options: OffsetOptions = DEFAULT_OFFSET_OPTIONS,
): OutlineInfo {
  const box = boundingBox(poly)
  return {
    width: box.width,
    height: box.height,
    minFeatureWidth: estimateMinFeatureWidth(poly, thresholds.minFeatureWidth, thresholds.minNarrowArea, options),
  }
}

export function getWarnings(
  params: CutterParams,
  outline: OutlineInfo,
  printer: PrinterProfile,
  thresholds: WarningThresholds = DEFAULT_WARNING_THRESHOLDS,
): Warning[] {
  const warnings: Warning[] = []
  const { lineWidth } = printer

  const minWall = thresholds.minWallLines * lineWidth
  if (params.wall < minWall - 1e-9) warnings.push({ code: 'wallTooThin', wall: params.wall, minWall })

  const lines = params.wall / lineWidth
  if (Math.abs(lines - Math.round(lines)) > thresholds.multipleTolerance) {
    warnings.push({
      code: 'wallNotMultiple',
      wall: params.wall,
      lineWidth,
      suggestions: [
        round3(Math.max(1, Math.floor(lines)) * lineWidth),
        round3(Math.max(1, Math.ceil(lines)) * lineWidth),
      ],
    })
  }

  if (outline.minFeatureWidth !== null) {
    warnings.push({ code: 'featureTooNarrow', width: outline.minFeatureWidth, threshold: thresholds.minFeatureWidth })
  }

  if (params.height > thresholds.maxHeight) {
    warnings.push({ code: 'heightTooHigh', height: params.height, threshold: thresholds.maxHeight })
  }

  const margin = 2 * (params.clearance + params.wall + params.flangeWidth)
  const footprintX = outline.width + margin
  const footprintY = outline.height + margin
  const fits =
    (footprintX <= printer.bedX && footprintY <= printer.bedY) ||
    (footprintX <= printer.bedY && footprintY <= printer.bedX)
  if (!fits) {
    warnings.push({ code: 'exceedsBed', footprintX, footprintY, bedX: printer.bedX, bedY: printer.bedY })
  }
  if (params.height > printer.bedZ) warnings.push({ code: 'exceedsBedHeight', height: params.height, bedZ: printer.bedZ })

  return warnings
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000
}

/**
 * Warnings of the stamp, pusher and detail rib modes. Kept in a separate union so existing exhaustive
 * switches over `Warning` keep compiling; the UI handles `AnyWarning`.
 */
export type ModeWarning =
  | { code: 'stampBlockGrown'; requestedWidth: number; requestedDepth: number; blockWidth: number; blockDepth: number }
  | { code: 'cavityTooShallow'; depth: number; minDepth: number }
  | { code: 'stampFloorThin'; floor: number; minFloor: number }
  | { code: 'stampNotchThin'; wall: number; minWall: number }
  | { code: 'stampExceedsBed'; blockWidth: number; blockDepth: number; bedX: number; bedY: number }
  | { code: 'pusherHandleShrunk'; requested: number; actual: number }
  | { code: 'pusherTooSmall'; inscribedDiameter: number; minDiameter: number }
  | { code: 'pusherSplit'; pieces: number }
  | { code: 'pusherThin'; width: number; threshold: number }
  | { code: 'ribTooThin'; ribWidth: number; minWidth: number }
  | { code: 'ribTooTall'; ribHeight: number; maxHeight: number }
  | { code: 'combinedExceedsBed'; footprintX: number; footprintY: number; bedX: number; bedY: number }
  | { code: 'ribsOutside'; outside: number; total: number }

export type AnyWarning = Warning | ModeWarning
