import * as clipperLib from 'js-angusj-clipper/web'
import { DEFAULT_OFFSET_OPTIONS } from '../config/defaults'
import { getClipper } from './offset'
import { signedArea } from './outline'
import type { DetailLine, OffsetOptions, Polygon, Region, Vec2 } from './types'

/** Clipper works on integers: 1 unit = 0.1 micrometre (same as offset.ts). */
const SCALE = 10000

type IntPath = { x: number; y: number }[]

const toInt = (ring: readonly Vec2[]): IntPath => ring.map(([x, y]) => ({ x: Math.round(x * SCALE), y: Math.round(y * SCALE) }))
const toRing = (path: readonly { x: number; y: number }[]): Polygon => path.map((q) => [q.x / SCALE, q.y / SCALE] as Vec2)

/** Wrap a single polygon as a region (made counter-clockwise). */
export function polygonRegion(poly: Polygon): Region {
  return [{ outer: signedArea(poly) < 0 ? [...poly].reverse() : poly, holes: [] }]
}

/** All rings of a region as clipper paths (outer counter-clockwise, holes clockwise). */
function regionPaths(region: Region): IntPath[] {
  return region.flatMap((p) => [toInt(p.outer), ...p.holes.map(toInt)])
}

function treeToRegion(tree: clipperLib.PolyTree): Region {
  const out: Region = []
  const visit = (node: clipperLib.PolyNode) => {
    for (const child of node.childs) {
      if (child.isHole) continue
      let outer = toRing(child.contour)
      if (signedArea(outer) < 0) outer = outer.reverse()
      const holes: Polygon[] = []
      for (const h of child.childs) {
        let ring = toRing(h.contour)
        if (signedArea(ring) > 0) ring = ring.reverse()
        if (ring.length >= 3) holes.push(ring)
        // islands inside a hole are outer polygons again
        visit(h)
      }
      if (outer.length >= 3) out.push({ outer, holes })
    }
  }
  visit(tree)
  return out
}

function clip(type: clipperLib.ClipType, subject: Region, clipRegion: Region): Region {
  const tree = getClipper().clipToPolyTree({
    clipType: type,
    subjectInputs: [{ data: regionPaths(subject), closed: true }],
    clipInputs: [{ data: regionPaths(clipRegion) }],
    subjectFillType: clipperLib.PolyFillType.NonZero,
    clipFillType: clipperLib.PolyFillType.NonZero,
  })
  return treeToRegion(tree)
}

/** Union of all regions (overlaps and touching parts are merged; holes are kept). */
export function unionRegions(...regions: Region[]): Region {
  const [first = [], ...rest] = regions
  return clip(clipperLib.ClipType.Union, first, rest.flat())
}

/** Parts of `a` that are not covered by `b`. */
export function differenceRegions(a: Region, b: Region): Region {
  return clip(clipperLib.ClipType.Difference, a, b)
}

/** Parts covered by both `a` and `b`. */
export function intersectRegions(a: Region, b: Region): Region {
  return clip(clipperLib.ClipType.Intersection, a, b)
}

/** Offset a region by `delta` mm (positive grows, holes shrink; negative shrinks). */
export function offsetRegion(
  region: Region,
  delta: number,
  join: 'miter' | 'round' = 'miter',
  options: OffsetOptions = DEFAULT_OFFSET_OPTIONS,
): Region {
  if (region.length === 0) return []
  if (delta === 0) return region
  const tree = getClipper().offsetToPolyTree({
    delta: delta * SCALE,
    miterLimit: options.miterLimit,
    arcTolerance: options.arcTolerance * SCALE,
    offsetInputs: [
      {
        data: regionPaths(region),
        joinType: join === 'miter' ? clipperLib.JoinType.Miter : clipperLib.JoinType.Round,
        endType: clipperLib.EndType.ClosedPolygon,
      },
    ],
  })
  return tree ? treeToRegion(tree) : []
}

/**
 * Offset open polylines into polygons of width `width` mm (each line is offset by width / 2 on
 * both sides, with round or square end caps and round joins). Overlapping results are unioned.
 * Lines with fewer than two distinct points are ignored.
 */
export function offsetOpenLines(
  lines: readonly DetailLine[],
  width: number,
  endType: 'round' | 'square' = 'round',
  options: OffsetOptions = DEFAULT_OFFSET_OPTIONS,
): Region {
  const paths = lines
    .map((l) => toInt(l))
    .filter((p) => p.length >= 2 && p.some((q) => q.x !== p[0]!.x || q.y !== p[0]!.y))
  if (paths.length === 0 || !(width > 0)) return []
  const tree = getClipper().offsetToPolyTree({
    delta: (width / 2) * SCALE,
    miterLimit: options.miterLimit,
    arcTolerance: Math.min(options.arcTolerance, width / 8) * SCALE,
    offsetInputs: [
      {
        data: paths,
        joinType: clipperLib.JoinType.Round,
        endType: endType === 'round' ? clipperLib.EndType.OpenRound : clipperLib.EndType.OpenSquare,
      },
    ],
  })
  return tree ? unionRegions(treeToRegion(tree)) : []
}

export function regionArea(region: Region): number {
  return region.reduce((s, p) => s + signedArea(p.outer) + p.holes.reduce((h, r) => h + signedArea(r), 0), 0)
}

/** Counter-clockwise regular polygon approximating a circle. */
export function circlePolygon(cx: number, cy: number, r: number, segments = 64): Polygon {
  return Array.from({ length: segments }, (_, i) => {
    const a = (2 * Math.PI * i) / segments
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as Vec2
  })
}

/** Counter-clockwise rectangle with rounded corners, centred on (cx, cy). */
export function roundedRect(cx: number, cy: number, w: number, d: number, radius: number, arcSegments = 16): Polygon {
  const r = Math.max(0, Math.min(radius, w / 2, d / 2))
  const hx = w / 2
  const hy = d / 2
  if (r === 0) return [[cx - hx, cy - hy], [cx + hx, cy - hy], [cx + hx, cy + hy], [cx - hx, cy + hy]]
  const centers: [number, number, number][] = [
    [cx + hx - r, cy - hy + r, -Math.PI / 2],
    [cx + hx - r, cy + hy - r, 0],
    [cx - hx + r, cy + hy - r, Math.PI / 2],
    [cx - hx + r, cy - hy + r, Math.PI],
  ]
  const out: Vec2[] = []
  for (const [x, y, a0] of centers) {
    for (let i = 0; i <= arcSegments; i++) {
      const a = a0 + (Math.PI / 2) * (i / arcSegments)
      out.push([x + r * Math.cos(a), y + r * Math.sin(a)])
    }
  }
  return out
}
