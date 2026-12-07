import { beforeAll, describe, expect, it } from 'vitest'
import { initGeometry } from '../src/geometry/offset'
import { boundingBox, signedArea } from '../src/geometry/outline'
import type { Vec2 } from '../src/geometry/types'
import {
  customShapeFromPreset,
  insertPointOnNearestEdge,
  isCustomShapeSimple,
  isSimplePolygon,
  movePoint,
  removePoint,
  resolveCustomShape,
  resolveCustomShapeRaw,
  resolveOutline,
  type CustomShape,
} from '../src/shapes/customShape'
import { SHAPE_PRESETS, getPreset } from '../src/shapes/presets'

beforeAll(initGeometry)

const half: Vec2[] = [
  [0, 10],
  [8, 6],
  [10, 0],
  [5, -8],
  [0, -10],
]
const shape = (over: Partial<CustomShape> = {}): CustomShape => ({
  id: 's',
  name: 'S',
  points: half,
  mirror: true,
  cornerRadius: 0,
  source: 'drawn',
  ...over,
})

describe('mirror resolution', () => {
  it('mirrors the right half without duplicating the axis points', () => {
    const p = resolveCustomShapeRaw(shape())
    expect(p).toHaveLength(8)
    expect(signedArea(p)).toBeGreaterThan(0)
    const b = boundingBox(p)
    expect(b.minX).toBeCloseTo(-10)
    expect(b.maxX).toBeCloseTo(10)
    expect(p.filter(([x]) => x === 0)).toHaveLength(2)
    expect(isSimplePolygon(p)).toBe(true)
  })

  it('clamps negative x to the axis', () => {
    const p = resolveCustomShapeRaw(shape({ points: [[0, 10], [-5, 0], [0, -10]] }))
    expect(p.every(([x]) => x === 0)).toBe(true) // degenerate but clamped, no negative x leaks out
  })

  it('non-mirrored shapes are used as is (made CCW)', () => {
    const cw: Vec2[] = [[0, 0], [0, 10], [10, 10], [10, 0]]
    const p = resolveCustomShapeRaw({ points: cw, mirror: false })
    expect(signedArea(p)).toBeCloseTo(100)
  })
})

describe('corner radius', () => {
  it('0 leaves the outline untouched, >0 rounds it', () => {
    expect(resolveCustomShape(shape())).toEqual(resolveCustomShapeRaw(shape()))
    const rounded = resolveCustomShape(shape({ cornerRadius: 2 }))
    expect(rounded.length).toBeGreaterThan(8)
    expect(Math.abs(signedArea(rounded))).toBeLessThan(Math.abs(signedArea(resolveCustomShapeRaw(shape()))))
  })

  it('cat ear tips stay sharp at radius 0 and get rounded at radius 2 (rounding in mm after scaling)', () => {
    const cat = getPreset('cat')
    const sharp = boundingBox(resolveOutline(cat, { width: 35 }, 0))
    const reference = boundingBox(cat.create())
    expect(sharp.height).toBeCloseTo(reference.height, 9)
    expect(sharp.width).toBeCloseTo(35, 9)
    const rounded = boundingBox(resolveOutline(cat, { width: 35 }, 2))
    expect(rounded.height).toBeLessThan(sharp.height - 0.1)
    // The same radius in mm on a bigger cat shrinks the tips by about the same absolute amount.
    const loss35 = sharp.height - rounded.height
    const big = boundingBox(resolveOutline(cat, { width: 70 }, 2))
    const loss70 = boundingBox(resolveOutline(cat, { width: 70 }, 0)).height - big.height
    expect(Math.abs(loss70 - loss35)).toBeLessThan(0.5 * loss35)
  })

  it('resolveOutline works for custom shapes and scales to height', () => {
    const o = resolveOutline(shape({ cornerRadius: 1 }), { height: 40 })
    expect(boundingBox(o).height).toBeLessThanOrEqual(40.0001)
    expect(boundingBox(o).height).toBeGreaterThan(39)
  })
})

describe('preset copy', () => {
  for (const preset of SHAPE_PRESETS) {
    it(`${preset.id} becomes a small, valid editable shape close to the original`, () => {
      const copy = customShapeFromPreset(preset)
      expect(copy.source).toBe('preset-copy')
      expect(copy.points.length).toBeLessThanOrEqual(60)
      expect(copy.points.length).toBeGreaterThanOrEqual(copy.mirror ? 2 : 3)
      expect(isCustomShapeSimple(copy)).toBe(true)
      const orig = boundingBox(preset.create())
      const b = boundingBox(resolveCustomShapeRaw(copy))
      expect(b.width).toBeCloseTo(orig.width, 0)
      expect(b.height).toBeCloseTo(orig.height, 0)
    })
  }

  it('symmetric presets become mirrored halves with end points on the axis', () => {
    const copy = customShapeFromPreset(getPreset('cat'))
    expect(copy.mirror).toBe(true)
    expect(copy.points.every(([x]) => x >= 0)).toBe(true)
    expect(copy.points[0]![0]).toBe(0)
    expect(copy.points[copy.points.length - 1]![0]).toBe(0)
    expect(copy.points[0]![1]).toBeGreaterThan(copy.points[copy.points.length - 1]![1])
  })
})

describe('point editing', () => {
  const square: Vec2[] = [[0, 0], [10, 0], [10, 10], [0, 10]]

  it('insertPointOnNearestEdge puts the point on the closest edge, incl. the closing edge', () => {
    const r = insertPointOnNearestEdge(square, [5, -3])
    expect(r.index).toBe(1)
    expect(r.points[1]).toEqual([5, 0])
    const closing = insertPointOnNearestEdge(square, [-3, 5])
    expect(closing.index).toBe(4)
    expect(closing.points[4]).toEqual([0, 5])
    expect(square).toHaveLength(4)
  })

  it('open mirrored half has no closing edge and clamps x', () => {
    const r = insertPointOnNearestEdge(half, [-4, 8], true)
    expect(r.points[r.index]![0]).toBeGreaterThanOrEqual(0)
    expect(r.points).toHaveLength(6)
  })

  it('removePoint refuses below the minimum', () => {
    expect(removePoint(square, 1)).toHaveLength(3)
    expect(removePoint([[0, 0], [1, 0], [0, 1]], 0)).toBeNull()
    expect(removePoint([[0, 0], [1, 1]], 0, true)).toBeNull()
    expect(removePoint([[0, 0], [1, 1], [0, 2]], 1, true)).toHaveLength(2)
    expect(removePoint(square, 9)).toBeNull()
  })

  it('movePoint is immutable, clamps x for mirrored halves and keeps the ends on the axis', () => {
    const moved = movePoint(square, 2, [12, 13])
    expect(moved[2]).toEqual([12, 13])
    expect(square[2]).toEqual([10, 10])
    expect(movePoint(half, 1, [-3, 4], true)[1]).toEqual([0, 4])
    expect(movePoint(half, 0, [4, 12], true)[0]).toEqual([0, 12])
    expect(movePoint(half, 4, [4, -12], true)[4]).toEqual([0, -12])
    expect(movePoint(half, 2, [11, 1], true)[2]).toEqual([11, 1])
  })
})

describe('isSimplePolygon', () => {
  it('accepts simple polygons, including concave ones', () => {
    expect(isSimplePolygon([[0, 0], [10, 0], [10, 10], [0, 10]])).toBe(true)
    expect(isSimplePolygon([[0, 0], [10, 0], [5, 3], [10, 10], [0, 10]])).toBe(true)
  })
  it('rejects a bow tie', () => {
    expect(isSimplePolygon([[0, 0], [10, 10], [10, 0], [0, 10]])).toBe(false)
  })
  it('rejects a point touching a far edge and too few points', () => {
    expect(isSimplePolygon([[0, 0], [10, 0], [10, 10], [5, 0], [0, 10]])).toBe(false)
    expect(isSimplePolygon([[0, 0], [1, 1]])).toBe(false)
    expect(isSimplePolygon([[0, 0], [1, 1], [1, 1]])).toBe(false)
  })
  it('all presets are simple', () => {
    for (const p of SHAPE_PRESETS) expect(isSimplePolygon(p.create())).toBe(true)
  })
})
