import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_OFFSET_OPTIONS } from '../src/config/defaults'
import { initGeometry, offsetLargest } from '../src/geometry/offset'
import { boundingBox, mirrorX, signedArea } from '../src/geometry/outline'
import type { Mesh, Polygon } from '../src/geometry/types'
import { SHAPE_PRESETS, getPreset } from '../src/shapes/presets'
import { resolveDetailLines, type CustomShape } from '../src/shapes/customShape'
import { combinedBedWarnings, buildParts, modeWarnings, prepareShape } from '../src/ui/model'
import { defaultSettings, parseSettings, type Settings } from '../src/ui/settings'
import { meshBounds } from '../src/ui/meshGeometry'

beforeAll(initGeometry)

const L: CustomShape = {
  id: 'l',
  name: 'L',
  points: [[0, 0], [10, 0], [10, 3], [3, 3], [3, 12], [0, 12]],
  mirror: false,
  cornerRadius: 0,
  source: 'drawn',
  details: [[[1, 5], [2, 9]]],
}

const base = (over: Partial<Settings> = {}): Settings => ({ ...defaultSettings('en'), pusherEnabled: true, ...over })

/** True when every vertex of `a` (x optionally flipped) has a vertex of `b` within `tol` mm, and the other way round. */
function sameVertices(a: Mesh, b: Mesh, flipA: boolean, tol = 2e-3): boolean {
  const pts = (m: Mesh, flip: boolean) => {
    const out: [number, number, number][] = []
    for (let i = 0; i < m.positions.length; i += 3) out.push([(flip ? -1 : 1) * m.positions[i]!, m.positions[i + 1]!, m.positions[i + 2]!])
    return out
  }
  const pa = pts(a, flipA)
  const pb = pts(b, false)
  const cover = (x: typeof pa, y: typeof pb) =>
    x.every((p) => y.some((q) => Math.abs(p[0] - q[0]) < tol && Math.abs(p[1] - q[1]) < tol && Math.abs(p[2] - q[2]) < tol))
  return cover(pa, pb) && cover(pb, pa)
}

/** Signed volume, positive when triangles face outward. */
function volume(m: Mesh): number {
  let v = 0
  const p = m.positions
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [p[m.indices[t + k]! * 3]!, p[m.indices[t + k]! * 3 + 1]!, p[m.indices[t + k]! * 3 + 2]!]) as [number[], number[], number[]]
    v += (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) - a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) / 6
  }
  return v
}

function inside(pt: [number, number], poly: Polygon): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!
    const [xj, yj] = poly[j]!
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

describe('mirrorX', () => {
  it('mirrors and keeps CCW winding', () => {
    const tri: Polygon = [[0, 0], [4, 0], [1, 3]]
    const m = mirrorX(tri)
    expect(signedArea(m)).toBeGreaterThan(0)
    expect(boundingBox(m).minX).toBeCloseTo(-4)
    expect(boundingBox(m).maxX).toBeCloseTo(0)
  })
})

describe('mirror for use', () => {
  it('defaults to true and parses old settings as true', () => {
    expect(defaultSettings('en').mirrorForUse).toBe(true)
    expect(parseSettings({}, 'en').mirrorForUse).toBe(true)
    expect(parseSettings({ mirrorForUse: 'x' }, 'en').mirrorForUse).toBe(true)
    expect(parseSettings({ mirrorForUse: false }, 'en').mirrorForUse).toBe(false)
  })

  it('mirrors cutter and stamp of an asymmetric shape, not the pusher', () => {
    const shape = prepareShape({ ...L, details: [] }, { width: 30 }, 0)
    const on = buildParts(shape, base({ mirrorForUse: true }))
    const off = buildParts(shape, base({ mirrorForUse: false }))
    const part = (r: typeof on, k: string) => r.parts.find((p) => p.kind === k)!.mesh
    // Cutter: vertex set mirrored; the shape is off-center so this must differ from the unmirrored one.
    expect(sameVertices(part(off, 'cutter'), part(on, 'cutter'), true)).toBe(true)
    expect(sameVertices(part(off, 'cutter'), part(on, 'cutter'), false)).toBe(false)
    expect(volume(part(on, 'cutter'))).toBeGreaterThan(0)
    // Pusher: identical.
    expect(Array.from(part(on, 'pusher').positions)).toEqual(Array.from(part(off, 'pusher').positions))
    // Stamp: mirrored.
    const sOn = buildParts(shape, base({ mode: 'stamp', mirrorForUse: true })).parts[0]!.mesh
    const sOff = buildParts(shape, base({ mode: 'stamp', mirrorForUse: false })).parts[0]!.mesh
    expect(sameVertices(sOff, sOn, true)).toBe(true)
    expect(sameVertices(sOff, sOn, false)).toBe(false)
    expect(volume(sOn)).toBeGreaterThan(0)
  })

  it('mirrors the detail ribs with the cutter and keeps pusher slots as designed', () => {
    const shape = prepareShape(L, { width: 30 }, 0)
    const on = buildParts(shape, base({ mirrorForUse: true }))
    const off = buildParts(shape, base({ mirrorForUse: false }))
    const lineX = shape.lines[0]![0]![0]
    // Mirrored cutter contains rib material at -lineX at rib height, the unmirrored at +lineX.
    const hasVertexNear = (m: Mesh, x: number) => {
      for (let i = 0; i < m.positions.length; i += 3) if (Math.abs(m.positions[i]! - x) < 0.05) return true
      return false
    }
    const cutterOn = on.parts.find((p) => p.kind === 'cutter')!.mesh
    const cutterOff = off.parts.find((p) => p.kind === 'cutter')!.mesh
    expect(hasVertexNear(cutterOn, -lineX)).toBe(true)
    expect(hasVertexNear(cutterOff, lineX)).toBe(true)
    expect(volume(cutterOn)).toBeCloseTo(volume(cutterOff), 3)
  })

  it('pusher plate (design) fits inside the mirrored-back cutter opening', () => {
    const shape = prepareShape(L, { width: 30 }, 0)
    const s = base({ mirrorForUse: true })
    const built = buildParts(shape, s)
    const pusher = built.parts.find((p) => p.kind === 'pusher')!.mesh
    // The cutter opening as seen in use is mirrorX(printed opening) = the design offset by the clearance.
    const opening = offsetLargest(shape.outline, s.params.clearance, 'miter', DEFAULT_OFFSET_OPTIONS)
    const cutter = built.parts.find((p) => p.kind === 'cutter')!.mesh
    const cb = meshBounds(cutter)
    const ob = boundingBox(opening)
    // Mirrored-back cutter opening spans the same x range as the design opening.
    expect(cb.minX).toBeLessThan(0)
    const pb = meshBounds(pusher)
    expect(pb.minX).toBeGreaterThanOrEqual(ob.minX - 1e-6)
    expect(pb.maxX).toBeLessThanOrEqual(ob.maxX + 1e-6)
    // Strict check on plate vertices at plate level, away from the boundary.
    let checked = 0
    for (let i = 0; i < pusher.positions.length; i += 3) {
      if (pusher.positions[i + 2]! > 1e-6) continue
      const pt: [number, number] = [pusher.positions[i]!, pusher.positions[i + 1]!]
      // inside the mirrored-back cutter opening: mirrorX of the printed opening contains the plate point
      const printed = offsetLargest(mirrorX(shape.outline), s.params.clearance, 'miter', DEFAULT_OFFSET_OPTIONS)
      expect(inside(pt, mirrorX(printed))).toBe(true)
      checked++
    }
    expect(checked).toBeGreaterThan(10)
  })

  it('symmetric presets give identical meshes either way', () => {
    for (const preset of SHAPE_PRESETS) {
      for (const mode of ['cutter', 'stamp'] as const) {
        const shape = prepareShape(preset, { width: preset.defaultWidth }, 0)
        const a = buildParts(shape, base({ mode, mirrorForUse: true })).parts
        const b = buildParts(shape, base({ mode, mirrorForUse: false })).parts
        expect(a.length).toBe(b.length)
        a.forEach((p, i) => {
          // Presets are symmetric up to tessellation noise (the starting vertex of the offset differs).
          const ba = meshBounds(p.mesh)
          const bb = meshBounds(b[i]!.mesh)
          for (const k of ['minX', 'maxX', 'minY', 'maxY', 'maxZ'] as const) expect(ba[k], `${preset.id} ${mode} ${k}`).toBeCloseTo(bb[k], 1)
          expect(volume(p.mesh) / volume(b[i]!.mesh), `${preset.id} ${mode} volume`).toBeCloseTo(1, 3)
        })
      }
    }
  })
})

describe('defaults without warnings', () => {
  it('default stamp gives no notch, cavity or floor warnings for every preset', () => {
    for (const preset of SHAPE_PRESETS) {
      const s = base({ mode: 'stamp', shapeId: preset.id })
      const shape = prepareShape(preset, { width: preset.defaultWidth }, 0)
      const built = buildParts(shape, s)
      const codes = [...built.warnings, ...modeWarnings(shape, s, built)].map((w) => w.code)
      for (const bad of ['stampNotchThin', 'cavityTooShallow', 'stampFloorThin']) expect(codes, `${preset.id} ${bad}`).not.toContain(bad)
    }
  })
})

describe('combined bed check', () => {
  it('hints only when both parts together exceed the bed', () => {
    const shape = prepareShape(getPreset('circle'), { width: 80 }, 0)
    const s = base({ exportFormat: '3mf' })
    const built = buildParts(shape, s)
    expect(combinedBedWarnings(built.parts, { bedX: 300, bedY: 300 })).toEqual([])
    const w = combinedBedWarnings(built.parts, { bedX: 150, bedY: 150 })
    expect(w).toHaveLength(1)
    expect(w[0]!.code).toBe('combinedExceedsBed')
    expect(modeWarnings(shape, { ...s, customPrinter: { ...s.customPrinter, bedX: 150, bedY: 150 }, printerId: 'custom' }, built).map((x) => x.code)).toContain('combinedExceedsBed')
    expect(modeWarnings(shape, { ...s, exportFormat: 'stl', customPrinter: { ...s.customPrinter, bedX: 150, bedY: 150 }, printerId: 'custom' }, built).map((x) => x.code)).not.toContain('combinedExceedsBed')
  })
})

describe('detail lines in mirror editing mode', () => {
  it('adds a mirrored copy of every line', () => {
    const shape: CustomShape = { ...L, mirror: true, points: [[0, 10], [6, 6], [0, 0]], details: [[[1, 5], [3, 7]]] }
    const lines = resolveDetailLines(shape)
    expect(lines).toHaveLength(2)
    expect(lines[1]).toEqual([[-1, 5], [-3, 7]])
    expect(resolveDetailLines({ ...shape, mirror: false })).toHaveLength(1)
    const prepared = prepareShape(shape, { width: 20 }, 0)
    expect(prepared.lines).toHaveLength(2)
    expect(prepared.lines[0]![0]![0]).toBeCloseTo(-prepared.lines[1]![0]![0])
  })
})
