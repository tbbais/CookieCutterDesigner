import * as clipperLib from 'js-angusj-clipper/web'
import { DEFAULT_OFFSET_OPTIONS } from '../config/defaults'
import { dedupe, ensureCCW, signedArea } from './outline'
import type { OffsetOptions, Polygon, Vec2 } from './types'

/** Clipper works on integers: 1 unit = 0.1 micrometre. */
const SCALE = 10000

let clipper: clipperLib.ClipperLibWrapper | null = null
let loading: Promise<void> | null = null

/**
 * Load the Clipper WASM module (falls back to asm.js). Call and await this once before using any
 * function that offsets polygons (offsetPolygon, buildCutter, roundCorners, shape presets, analyzeOutline).
 */
export function initGeometry(): Promise<void> {
  loading ??= clipperLib
    .loadNativeClipperLibInstanceAsync(clipperLib.NativeClipperLibRequestedFormat.WasmWithAsmJsFallback)
    .then((instance) => {
      clipper = instance
    })
  return loading
}

/** The initialised Clipper instance (throws before initGeometry resolved). */
export function getClipper(): clipperLib.ClipperLibWrapper {
  if (!clipper) throw new Error('Geometry is not initialised: await initGeometry() first')
  return clipper
}

/**
 * Offset a polygon by `delta` mm (positive grows, negative shrinks).
 * Returns all outer rings of the result (holes are dropped), counter-clockwise.
 * Joins are mitered by default so sharp corners stay sharp; use 'round' to round them.
 */
export function offsetPolygon(
  poly: Polygon,
  delta: number,
  join: 'miter' | 'round' = 'miter',
  options: OffsetOptions = DEFAULT_OFFSET_OPTIONS,
): Polygon[] {
  if (delta === 0) return [ensureCCW(poly)]
  const input = ensureCCW(poly).map(([x, y]) => ({ x: Math.round(x * SCALE), y: Math.round(y * SCALE) }))
  const solution = getClipper().offsetToPaths({
    delta: delta * SCALE,
    miterLimit: options.miterLimit,
    arcTolerance: options.arcTolerance * SCALE,
    offsetInputs: [
      {
        data: input,
        joinType: join === 'miter' ? clipperLib.JoinType.Miter : clipperLib.JoinType.Round,
        endType: clipperLib.EndType.ClosedPolygon,
      },
    ],
  })
  if (!solution || solution.length === 0) return []
  // Outer rings share the orientation of the largest ring; holes have the opposite one.
  const rings = solution.map((p) => p.map((q) => [q.x / SCALE, q.y / SCALE] as Vec2))
  const largest = rings.reduce((a, b) => (Math.abs(signedArea(b)) > Math.abs(signedArea(a)) ? b : a))
  const outerSign = Math.sign(signedArea(largest))
  return rings.filter((r) => Math.sign(signedArea(r)) === outerSign).map((r) => ensureCCW(dedupe(r, options.cleanDistance)))
}

/** Like offsetPolygon but returns only the largest result ring. Throws if the shape vanishes. */
export function offsetLargest(
  poly: Polygon,
  delta: number,
  join: 'miter' | 'round' = 'miter',
  options: OffsetOptions = DEFAULT_OFFSET_OPTIONS,
): Polygon {
  const rings = offsetPolygon(poly, delta, join, options)
  if (rings.length === 0) throw new Error(`Offset of ${delta} mm removes the whole shape`)
  return rings.reduce((a, b) => (Math.abs(signedArea(b)) > Math.abs(signedArea(a)) ? b : a))
}

/**
 * Round convex and concave corners with radius ~r (mm):
 * offset(+r).offset(-2r).offset(+r) with round joins, like the plan's buffer chain.
 *
 * The arcs are made fine (r / 500 tolerance, ~50 steps per full circle) on purpose: a later mitered
 * offset puts a miter at every arc vertex, and with coarse arcs that would add up to visible overshoot.
 */
export function roundCorners(
  poly: Polygon,
  r: number,
  options: OffsetOptions = DEFAULT_OFFSET_OPTIONS,
): Polygon {
  if (r <= 0) return ensureCCW(poly)
  const fine: OffsetOptions = {
    ...options,
    arcTolerance: Math.min(options.arcTolerance, r / 500),
    cleanDistance: Math.min(options.cleanDistance, r / 20),
  }
  let result = offsetLargest(poly, r, 'round', fine)
  result = offsetLargest(result, -2 * r, 'round', fine)
  return offsetLargest(result, r, 'round', fine)
}
