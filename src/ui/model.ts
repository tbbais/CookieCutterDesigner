import { buildPusher, type PusherResult } from '../geometry/pusher'
import { buildCutterWithRibs, getRibWarnings } from '../geometry/ribs'
import { buildStamp, getStampBedWarnings, type StampResult } from '../geometry/stamp'
import type { DetailLine, Mesh, Polygon, RibParams } from '../geometry/types'
import type { AnyWarning } from '../geometry/warnings'
import { mirrorLinesX, mirrorX } from '../geometry/outline'
import { mapDetailLines, resolveDetailLines, resolveOutlineWithTransform, type CustomShape } from '../shapes/customShape'
import { layoutParts } from './layout'
import { meshBounds } from './meshGeometry'
import type { ShapePreset } from '../shapes/presets'
import { resolvePrinter, type RibSettings, type Settings } from './settings'

export type PartKind = 'cutter' | 'pusher' | 'stamp'

export interface BuiltPart {
  kind: PartKind
  mesh: Mesh
}

/** A scaled outline with the detail lines mapped to the same mm space. */
export interface PreparedShape {
  outline: Polygon
  lines: DetailLine[]
}

/** Rib height follows the cutter: height - headroom, never below 0.5 mm. */
export function resolveRibParams(r: RibSettings, cutterHeight: number, clearance: number): RibParams {
  return {
    ribWidth: r.ribWidth,
    ribHeight: Math.max(0.5, cutterHeight - r.headroom),
    wallOverlap: r.wallOverlap,
    clearance,
    endType: r.endType,
  }
}

/** Outline in mm for a size, plus the shape's detail lines scaled and centered exactly like the outline. */
export function prepareShape(
  source: ShapePreset | CustomShape,
  size: { width?: number; height?: number },
  presetCornerRadius: number,
): PreparedShape {
  const custom = 'points' in source
  const { polygon, transform } = resolveOutlineWithTransform(source, size, custom ? undefined : presetCornerRadius)
  const details = custom ? resolveDetailLines(source) : []
  return { outline: polygon, lines: mapDetailLines(details, transform) }
}

export interface PartsResult {
  parts: BuiltPart[]
  warnings: AnyWarning[]
  stamp: StampResult | null
  pusher: PusherResult | null
}

type BuildSettings = Pick<Settings, 'mode' | 'mirrorForUse' | 'params' | 'offset' | 'stamp' | 'pusher' | 'pusherEnabled' | 'ribs'>

/**
 * Builds the parts of the current mode: the cutter (with ribs) and optionally a pusher, or the stamp.
 * Needs `await initGeometry()`. Throws RangeError on invalid parameters.
 */
export function buildParts(shape: PreparedShape, s: BuildSettings): PartsResult {
  // Cutter and stamp are used flipped over, so they are printed mirrored; the pusher keeps the design.
  const mirror = s.mirrorForUse
  const pusherOutline = shape.outline
  const pusherLines = shape.lines
  const outline = mirror ? mirrorX(shape.outline) : shape.outline
  const lines = mirror ? mirrorLinesX(shape.lines) : shape.lines
  const ribParams = resolveRibParams(s.ribs, s.params.height, s.params.clearance)
  const ribs = lines.length > 0 ? { lines, params: ribParams } : undefined
  if (s.mode === 'stamp') {
    const stamp = buildStamp(outline, s.stamp, ribs, undefined, s.offset)
    return { parts: [{ kind: 'stamp', mesh: stamp.mesh }], warnings: stamp.warnings, stamp, pusher: null }
  }
  const mesh = buildCutterWithRibs(outline, s.params, lines, ribParams, s.offset)
  const parts: BuiltPart[] = [{ kind: 'cutter', mesh }]
  if (!s.pusherEnabled) return { parts, warnings: [], stamp: null, pusher: null }
  const pusherRibs = pusherLines.length > 0 ? { lines: pusherLines, params: ribParams } : undefined
  const pusher = buildPusher(pusherOutline, { ...s.pusher, clearance: s.params.clearance }, pusherRibs, undefined, s.offset)
  if (pusher.mesh.indices.length > 0) parts.push({ kind: 'pusher', mesh: pusher.mesh })
  return { parts, warnings: pusher.warnings, stamp: null, pusher }
}

/** Hint when the parts of a 3MF (side by side, 10 mm gap) together do not fit the bed. */
export function combinedBedWarnings(parts: readonly BuiltPart[], printer: { bedX: number; bedY: number }): AnyWarning[] {
  if (parts.length < 2) return []
  const { total } = layoutParts(parts.map((p) => meshBounds(p.mesh)))
  const w = total.maxX - total.minX
  const d = total.maxY - total.minY
  const fits = (w <= printer.bedX && d <= printer.bedY) || (w <= printer.bedY && d <= printer.bedX)
  return fits ? [] : [{ code: 'combinedExceedsBed', footprintX: w, footprintY: d, bedX: printer.bedX, bedY: printer.bedY }]
}

/** Extra mode warnings that need the printer or the outline (rib checks, bed checks for stamp and pusher). */
export function modeWarnings(shape: PreparedShape, s: Settings, built: PartsResult): AnyWarning[] {
  const printer = resolvePrinter(s)
  const out: AnyWarning[] = [...built.warnings]
  const ribParams = resolveRibParams(s.ribs, s.params.height, s.params.clearance)
  if (s.mode === 'stamp') {
    if (built.stamp) {
      out.push(...getStampBedWarnings(built.stamp, printer))
      if (built.stamp.blockHeight > printer.bedZ) out.push({ code: 'exceedsBedHeight', height: built.stamp.blockHeight, bedZ: printer.bedZ })
    }
    out.push(...getRibWarnings(shape.outline, shape.lines, ribParams, printer, undefined, undefined, s.offset))
  } else {
    out.push(...getRibWarnings(shape.outline, shape.lines, ribParams, printer, s.params.height, undefined, s.offset))
    if (s.pusherEnabled) {
      if (s.exportFormat === '3mf') out.push(...combinedBedWarnings(built.parts, printer))
      const h = s.pusher.thickness + s.pusher.handleHeight
      if (h > printer.bedZ) out.push({ code: 'exceedsBedHeight', height: h, bedZ: printer.bedZ })
    }
  }
  return out
}
