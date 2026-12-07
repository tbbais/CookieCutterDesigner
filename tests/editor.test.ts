import { describe, expect, it } from 'vitest'
import { boundingBox, signedArea } from '../src/geometry/outline'
import type { Vec2 } from '../src/geometry/types'
import { isSimplePolygon, resolveCustomShapeRaw } from '../src/shapes/customShape'
import { createBlobShape } from '../src/shapes/library'
import { fullToHalf, halfToFull } from '../src/shapes/mirror'
import { fitView, gridStep, pinchView, snapPoint, zoomAt, type View } from '../src/ui/editorView'
import { emptyHistory, pushHistory, redoHistory, undoHistory } from '../src/ui/history'

describe('history', () => {
  it('undoes and redoes', () => {
    let h = emptyHistory<number>()
    h = pushHistory(h, 1) // state was 1, now 2
    h = pushHistory(h, 2) // state was 2, now 3
    const u = undoHistory(h, 3)!
    expect(u.state).toBe(2)
    const u2 = undoHistory(u.history, 2)!
    expect(u2.state).toBe(1)
    expect(undoHistory(u2.history, 1)).toBeNull()
    const r = redoHistory(u2.history, 1)!
    expect(r.state).toBe(2)
    expect(redoHistory(r.history, 2)!.state).toBe(3)
  })

  it('clears redo on a new change and caps the stack', () => {
    let h = pushHistory(emptyHistory<number>(), 1)
    const u = undoHistory(h, 2)!
    h = pushHistory(u.history, 5)
    expect(redoHistory(h, 6)).toBeNull()
    let big = emptyHistory<number>()
    for (let i = 0; i < 150; i++) big = pushHistory(big, i, 100)
    expect(big.past).toHaveLength(100)
  })
})

describe('mirror conversion', () => {
  it('round-trips a mirrored shape through a full outline', () => {
    const blob = createBlobShape('x', 'x')
    const full = halfToFull(blob.points)
    expect(isSimplePolygon(full)).toBe(true)
    const half = fullToHalf(full)
    const again = resolveCustomShapeRaw({ points: half, mirror: true })
    const orig = resolveCustomShapeRaw(blob)
    expect(Math.abs(signedArea(again))).toBeCloseTo(Math.abs(signedArea(orig)), 6)
    expect(half[0]![0]).toBe(0)
    expect(half[half.length - 1]![0]).toBe(0)
    expect(half[0]![1]).toBeGreaterThan(half[half.length - 1]![1])
  })

  it('keeps the right part of an asymmetric outline and adds axis crossings', () => {
    const tri: Vec2[] = [[-10, 0], [10, 0], [10, 10], [-10, 10]] // square, x from -10 to 10
    const shifted = tri.map(([x, y]) => [x + 4, y] as Vec2) // x from -6 to 14
    const half = fullToHalf(shifted)
    const box = boundingBox(resolveCustomShapeRaw({ points: half, mirror: true }))
    expect(box.width).toBeCloseTo(28, 6) // 14 wide on each side
    expect(half[0]![0]).toBe(0)
    expect(half[half.length - 1]![0]).toBe(0)
  })

  it('handles a shape that lies entirely right of the axis', () => {
    const half = fullToHalf([[5, 0], [15, 0], [15, 10], [5, 10]])
    expect(half.length).toBeGreaterThanOrEqual(2)
    expect(half.every(([x]) => x >= 0)).toBe(true)
    expect(half[0]![0]).toBe(0)
  })
})

describe('editor view helpers', () => {
  it('fits all points', () => {
    const v = fitView([[0, 0], [40, 20]], 800, 400)
    expect(v.cx).toBe(20)
    expect(v.cy).toBe(10)
    expect(v.w).toBeGreaterThanOrEqual(40)
  })

  it('snaps to 0.5 mm', () => {
    expect(snapPoint([1.26, -2.8])).toEqual([1.5, -3])
  })

  it('picks a grid step and zooms around a point', () => {
    expect(gridStep(0.05)).toBe(1)
    const z = zoomAt({ cx: 0, cy: 0, w: 100 }, [10, 10], 0.5)
    expect(z.w).toBe(50)
    expect(z.cx).toBe(5)
    expect(z.cy).toBe(5)
  })
})

describe('pinchView', () => {
  const W = 800
  const H = 600
  const toWorld = (v: View, p: Vec2): Vec2 => [v.cx + (p[0] - W / 2) * (v.w / W), v.cy - (p[1] - H / 2) * (v.w / W)]
  const start: View = { cx: 5, cy: -3, w: 60 }

  it('keeps the world point under the midpoint fixed when only zooming', () => {
    const m: Vec2 = [300, 200]
    const v = pinchView(start, W, H, m, m, 100, 200)
    expect(v.w).toBeCloseTo(30)
    const a = toWorld(start, m)
    const b = toWorld(v, m)
    expect(b[0]).toBeCloseTo(a[0])
    expect(b[1]).toBeCloseTo(a[1])
  })

  it('moves the world point with the midpoint (pan plus zoom)', () => {
    const m0: Vec2 = [300, 200]
    const m1: Vec2 = [350, 260]
    const v = pinchView(start, W, H, m0, m1, 100, 50)
    const a = toWorld(start, m0)
    const b = toWorld(v, m1)
    expect(b[0]).toBeCloseTo(a[0])
    expect(b[1]).toBeCloseTo(a[1])
  })

  it('pans only at equal distance and clamps the zoom', () => {
    const v = pinchView(start, W, H, [100, 100], [200, 100], 50, 50)
    expect(v.w).toBe(60)
    expect(v.cx).toBeCloseTo(5 - 100 * (60 / W))
    expect(pinchView(start, W, H, [0, 0], [0, 0], 1, 1e6).w).toBe(2)
  })
})
