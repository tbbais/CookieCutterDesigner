import { beforeAll, describe, expect, it } from 'vitest'
import {
  DEFAULT_CUTTER_PARAMS as C,
  DEFAULT_PUSHER_PARAMS as PP,
  DEFAULT_RIB_PARAMS as RP,
  DEFAULT_STAMP_PARAMS as SP,
} from '../src/config/defaults'
import { PRINTER_PROFILES } from '../src/config/printers'
import { buildCutter } from '../src/geometry/cutter'
import { extrudeRegion, mergeMeshes } from '../src/geometry/extrude'
import { initGeometry, offsetLargest } from '../src/geometry/offset'
import { boundingBox, scaleToWidth, signedArea } from '../src/geometry/outline'
import { buildPusher } from '../src/geometry/pusher'
import {
  circlePolygon,
  differenceRegions,
  intersectRegions,
  offsetOpenLines,
  polygonRegion,
  regionArea,
  roundedRect,
  unionRegions,
} from '../src/geometry/region'
import { buildCutterWithRibs, buildRibs, computeRibRegion, getRibWarnings } from '../src/geometry/ribs'
import { buildStamp, getStampBedWarnings } from '../src/geometry/stamp'
import type { DetailLine, Polygon, StampParams } from '../src/geometry/types'
import { getPreset } from '../src/shapes/presets'
import { analyzeMesh, distToPolygon, samplePolygon } from './helpers'

const shape = (id: string, width = getPreset(id).defaultWidth): Polygon => scaleToWidth(getPreset(id).create(), width)
const crossLines = (poly: Polygon): DetailLine[] => {
  const b = boundingBox(poly)
  const cx = (b.minX + b.maxX) / 2
  const cy = (b.minY + b.maxY) / 2
  return [
    [[b.minX - 5, cy], [b.maxX + 5, cy]], // runs through both walls
    [[cx, cy - 4], [cx, cy + 4]], // crosses the first line, ends inside
  ]
}
const ribRegionArea = (poly: Polygon) => regionArea(computeRibRegion(poly, crossLines(poly), RP))

beforeAll(initGeometry)

describe('region helpers and extrusion', () => {
  it('boolean ops keep holes and extrude to watertight solids', () => {
    const outer = polygonRegion(roundedRect(0, 0, 20, 20, 2))
    const hole = polygonRegion(circlePolygon(0, 0, 4))
    const ring = differenceRegions(outer, hole)
    expect(ring).toHaveLength(1)
    expect(ring[0]!.holes).toHaveLength(1)
    const r = analyzeMesh(extrudeRegion(ring, 1, 4))
    expect(r.badEdges).toBe(0)
    expect(r.volume).toBeCloseTo(regionArea(ring) * 3, 1)
    expect(regionArea(intersectRegions(outer, hole))).toBeCloseTo(regionArea(hole), 3)
    expect(unionRegions(outer, hole)).toHaveLength(1)
  })

  it('merged meshes are disjoint closed shells', () => {
    const a = extrudeRegion(polygonRegion(circlePolygon(0, 0, 3)), 0, 2)
    const b = extrudeRegion(polygonRegion(circlePolygon(1, 0, 3)), 0, 5) // overlaps a
    const r = analyzeMesh(mergeMeshes([a, b]))
    expect(r.badEdges).toBe(0)
    expect(r.volume).toBeCloseTo(analyzeMesh(a).volume + analyzeMesh(b).volume, 3)
  })

  it('open polylines become polygons of the requested width', () => {
    const line: DetailLine = [[0, 0], [10, 0]]
    const round = offsetOpenLines([line], 0.8, 'round')
    const square = offsetOpenLines([line], 0.8, 'square')
    expect(boundingBox(round[0]!.outer).height).toBeCloseTo(0.8, 2)
    expect(boundingBox(round[0]!.outer).width).toBeGreaterThan(10.7)
    expect(regionArea(square)).toBeCloseTo(10.8 * 0.8, 2)
  })
})

describe('stamp', () => {
  let cat: Polygon
  beforeAll(() => {
    cat = shape('cat', 35)
  })

  it('default cat: one watertight 56 x 56 x 9 solid, cavity 4 mm deep', () => {
    const s = buildStamp(cat, SP)
    const r = analyzeMesh(s.mesh)
    expect(r.badEdges).toBe(0)
    expect(r.volume).toBeGreaterThan(0)
    expect(r.max[0] - r.min[0]).toBeCloseTo(56, 2)
    expect(r.max[1] - r.min[1]).toBeCloseTo(56, 2)
    expect(r.min[2]).toBe(0)
    expect(r.max[2]).toBeCloseTo(9, 4)
    expect(s.blockWidth).toBe(56)
    expect(s.warnings.find((w) => w.code === 'stampBlockGrown')).toBeUndefined()
    expect(s.floorZ).toBeCloseTo(5, 6)
    // The floor is at z = 5: a vertex ring exists there, and none lies between floor and top except slice rings.
    const zs = new Set<number>()
    for (let i = 2; i < r.triangles * 0 + (s.mesh.positions.length as number); i += 3) zs.add(Math.round(s.mesh.positions[i]! * 1000) / 1000)
    expect(zs.has(5)).toBe(true)
    expect(s.slices).toBe(8)
  })

  it('cavity is wider at the top by the draft', () => {
    const s = buildStamp(cat, SP)
    expect(s.floorOffset).toBeCloseTo(SP.clearance + SP.draftPerMm * 0.5, 6)
    expect(s.topOffset).toBeCloseTo(SP.clearance + SP.draftPerMm * SP.cavityDepth, 6)
    const pos = s.mesh.positions
    const cb = boundingBox(cat)
    const bb = { cx: (cb.minX + cb.maxX) / 2, cy: (cb.minY + cb.maxY) / 2 }
    const width = (z: number) => {
      let lo = Infinity
      let hi = -Infinity
      for (let i = 0; i < pos.length; i += 3) {
        // cavity vertices only (inside the block, x within the shape's reach)
        if (Math.abs(pos[i + 2]! - z) > 1e-3 || Math.abs(pos[i]! - bb.cx) > 19 || Math.abs(pos[i + 1]! - bb.cy) > 25) continue
        lo = Math.min(lo, pos[i]!)
        hi = Math.max(hi, pos[i]!)
      }
      return hi - lo
    }
    const b = boundingBox(cat)
    const wTop = width(9)
    const wBottom = width(5)
    expect(wTop - wBottom).toBeCloseTo(2 * SP.draftPerMm * (SP.cavityDepth - 0.5), 1)
    expect(wBottom).toBeGreaterThan(b.width + 2 * SP.clearance - 0.01)
  })

  it('grips: block area is smaller than the rounded rectangle (notches present)', () => {
    const withNotch = analyzeMesh(buildStamp(cat, SP).mesh).volume
    const none = analyzeMesh(buildStamp(cat, { ...SP, notchRadius: 0 }).mesh).volume
    expect(none - withNotch).toBeGreaterThan(2 * (Math.PI * 8 * 8) / 2 * 5) // 2 half discs, at least 5 mm tall (cavity not affected)
    expect(analyzeMesh(buildStamp(cat, { ...SP, notchRadius: 0 }).mesh).badEdges).toBe(0)
  })

  it('grows for a 50 mm shape and warns', () => {
    const big = shape('cat', 50)
    const s = buildStamp(big, SP)
    const b = boundingBox(big)
    expect(s.blockWidth).toBeCloseTo(70, 6)
    expect(s.blockDepth).toBeCloseTo(Math.max(56, b.height + 20), 6)
    const r = analyzeMesh(s.mesh)
    expect(r.badEdges).toBe(0)
    expect(r.max[0] - r.min[0]).toBeCloseTo(s.blockWidth, 2)
    expect(s.warnings.some((w) => w.code === 'stampBlockGrown')).toBe(true)
  })

  it('is watertight for every preset and with a flat (draft 0) cavity', () => {
    for (const id of ['cat', 'circle', 'heart', 'star', 'oval']) {
      const p = shape(id)
      expect(analyzeMesh(buildStamp(p, SP).mesh).badEdges, id).toBe(0)
    }
    const flat = buildStamp(cat, { ...SP, draftPerMm: 0 })
    expect(flat.slices).toBe(1)
    expect(analyzeMesh(flat.mesh).badEdges).toBe(0)
  })

  it('detail lines become raised ribs on the floor in the same watertight solid', () => {
    const lines = crossLines(cat)
    const plain = buildStamp(cat, SP)
    const ribbed = buildStamp(cat, SP, { lines, params: RP })
    const r = analyzeMesh(ribbed.mesh)
    expect(r.badEdges).toBe(0)
    expect(r.volume).toBeGreaterThan(analyzeMesh(plain.mesh).volume)
    expect(r.max[2]).toBeCloseTo(9, 4)
    let ribTop = 0
    for (let i = 2; i < ribbed.mesh.positions.length; i += 3) if (Math.abs(ribbed.mesh.positions[i]! - (5 + SP.ribHeight)) < 1e-3) ribTop++
    expect(ribTop).toBeGreaterThan(8)
  })

  it('warnings: shallow cavity, thin floor, bed', () => {
    const s = buildStamp(cat, { ...SP, cavityDepth: 1.5, blockHeight: 2.5 })
    const codes = s.warnings.map((w) => w.code)
    expect(codes).toContain('cavityTooShallow')
    expect(codes).toContain('stampFloorThin')
    const small = PRINTER_PROFILES.find((p) => p.id === 'generic-0.4')!
    expect(getStampBedWarnings({ blockWidth: 250, blockDepth: 50, blockHeight: 9 }, small)).toHaveLength(1)
    expect(getStampBedWarnings(buildStamp(cat, SP), small)).toHaveLength(0)
  })

  it('rejects invalid params', () => {
    expect(() => buildStamp(cat, { ...SP, cavityDepth: 9 } as StampParams)).toThrow(RangeError)
  })
})

describe('ribs', () => {
  let cat: Polygon
  beforeAll(() => {
    cat = shape('cat', 35)
  })
  let lines: DetailLine[]
  beforeAll(() => {
    lines = crossLines(cat)
  })

  it('rib shells are watertight, between z 0 and ribHeight (default height - 3)', () => {
    expect(RP.ribWidth).toBeCloseTo(0.8, 9)
    expect(RP.ribHeight).toBe(C.height - 3)
    const m = buildRibs(cat, lines, RP)
    const r = analyzeMesh(m)
    expect(r.badEdges).toBe(0)
    expect(r.volume).toBeGreaterThan(0)
    expect(r.min[2]).toBe(0)
    expect(r.max[2]).toBeCloseTo(11, 4)
  })

  it('crossing lines are unioned into one polygon and clipped to the outline plus overlap', () => {
    const region = computeRibRegion(cat, lines, RP)
    expect(region).toHaveLength(1)
    const limit = offsetLargest(cat, RP.clearance + RP.wallOverlap)
    const lb = boundingBox(limit)
    const rb = boundingBox(region[0]!.outer)
    expect(rb.minX).toBeGreaterThanOrEqual(lb.minX - 1e-3)
    expect(rb.maxX).toBeLessThanOrEqual(lb.maxX + 1e-3)
    // The horizontal line stuck out 5 mm on both sides but is cut at the wall + overlap.
    expect(rb.width).toBeLessThan(boundingBox(cat).width + 2 * (RP.clearance + RP.wallOverlap) + 1e-3)
    expect(rb.width).toBeGreaterThan(boundingBox(cat).width - 4)
  })

  it('cutter with ribs: cutter shell unchanged plus rib shells, still closed', () => {
    const plain = buildCutter(cat, C)
    const m = buildCutterWithRibs(cat, C, lines, RP)
    expect(m.indices.length).toBeGreaterThan(plain.indices.length)
    for (let i = 0; i < plain.positions.length; i++) expect(m.positions[i]).toBe(plain.positions[i])
    const r = analyzeMesh(m)
    expect(r.badEdges).toBe(0)
    expect(r.volume).toBeGreaterThan(analyzeMesh(plain).volume)
    expect(buildCutterWithRibs(cat, C, [], RP).indices.length).toBe(plain.indices.length)
  })

  it('warnings', () => {
    const p = PRINTER_PROFILES[0]!
    expect(getRibWarnings(cat, lines, RP, p, C.height)).toEqual([])
    const w = getRibWarnings(cat, [...lines, [[100, 100], [110, 100]]], { ...RP, ribWidth: 0.4, ribHeight: 14 }, p, C.height).map((x) => x.code)
    expect(w).toEqual(expect.arrayContaining(['ribTooThin', 'ribTooTall', 'ribsOutside']))
    expect(ribRegionArea(cat)).toBeGreaterThan(0)
  })
})

describe('pusher', () => {
  let cat: Polygon
  beforeAll(() => {
    cat = shape('cat', 35)
  })

  it('plate fits inside the cutter opening with the gap; handle on top; watertight', () => {
    const res = buildPusher(cat, PP)
    const r = analyzeMesh(res.mesh)
    expect(r.badEdges).toBe(0)
    expect(r.volume).toBeGreaterThan(0)
    expect(r.min[2]).toBe(0)
    expect(r.max[2]).toBeCloseTo(PP.thickness + PP.handleHeight, 4)
    expect(res.pieces).toBe(1)
    expect(res.handleDiameter).toBeCloseTo(12, 3)
    expect(res.warnings.find((w) => w.code === 'pusherSplit')).toBeUndefined()
    const opening = offsetLargest(cat, C.clearance)
    // Every plate vertex is inside the opening, and the closest ones are `gap` away from the cutter wall.
    let min = Infinity
    for (const p of res.plate) {
      for (const q of samplePolygon(p.outer, 0.3)) {
        min = Math.min(min, distToPolygon(q, opening))
      }
    }
    expect(min).toBeGreaterThan(PP.gap - 0.02)
    expect(min).toBeLessThan(PP.gap + 0.05)
    const inside = res.plate[0]!.outer.every(([x, y]) => {
      let c = false
      for (let i = 0, j = opening.length - 1; i < opening.length; j = i++) {
        const [xi, yi] = opening[i]!
        const [xj, yj] = opening[j]!
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
      }
      return c
    })
    expect(inside).toBe(true)
    expect(signedArea(res.plate[0]!.outer)).toBeGreaterThan(0)
  })

  it('handle shrinks (and warns) when the plate is small', () => {
    const tiny = shape('circle', 7)
    const res = buildPusher(tiny, PP)
    expect(analyzeMesh(res.mesh).badEdges).toBe(0)
    expect(res.handleDiameter).toBeLessThan(7)
    expect(res.handleDiameter).toBeGreaterThan(0)
    expect(res.warnings.map((w) => w.code)).toContain('pusherTooSmall')
    const mid = buildPusher(shape('circle', 12), PP)
    expect(mid.warnings.map((w) => w.code)).toContain('pusherHandleShrunk')
  })

  it('slots where ribs pass, plate splits are flagged', () => {
    const lines = crossLines(cat)
    const plain = buildPusher(cat, PP)
    const slotted = buildPusher(cat, PP, { lines, params: RP })
    expect(analyzeMesh(slotted.mesh).badEdges).toBe(0)
    const area = (r: typeof plain) => regionArea(r.plate)
    expect(area(slotted)).toBeLessThan(area(plain))
    // The rib centre line is clear of plate material (slot half width = ribWidth / 2 + gap).
    const b = boundingBox(cat)
    const cy = (b.minY + b.maxY) / 2
    const probe = polygonRegion([[b.minX - 1, cy - 0.3], [b.maxX + 1, cy - 0.3], [b.maxX + 1, cy + 0.3], [b.minX - 1, cy + 0.3]])
    expect(regionArea(intersectRegions(slotted.plate, probe))).toBeCloseTo(0, 6)
    expect(regionArea(intersectRegions(plain.plate, probe))).toBeGreaterThan(5)
    // The horizontal line spans the whole width, so the plate is cut in two (and the vertical one splits again).
    expect(slotted.pieces).toBeGreaterThan(1)
    expect(slotted.warnings.some((w) => w.code === 'pusherSplit')).toBe(true)
  })
})

describe('defaults reproduce the plan', () => {
  it('numbers', () => {
    expect(SP).toMatchObject({ blockWidth: 56, blockDepth: 56, blockHeight: 9, cornerRadius: 4, minMargin: 10, cavityDepth: 4, clearance: 0.15, sliceHeight: 0.5 })
    expect(SP.draftPerMm * 0.5).toBeCloseTo(0.06, 9)
    expect(PP).toMatchObject({ thickness: 2.5, gap: 0.4, handleDiameter: 12, handleHeight: 15 })
  })
})
