import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CUTTER_PARAMS as P } from '../src/config/defaults'
import { buildCutter } from '../src/geometry/cutter'
import { initGeometry, offsetLargest } from '../src/geometry/offset'
import { boundingBox, scaleToWidth } from '../src/geometry/outline'
import type { Polygon, Vec2 } from '../src/geometry/types'
import { getPreset, SHAPE_PRESETS } from '../src/shapes/presets'
import { analyzeMesh, samplePolygon, wallError } from './helpers'

const shape = (id: string, width = getPreset(id).defaultWidth): Polygon => scaleToWidth(getPreset(id).create(), width)

beforeAll(initGeometry)

describe('wall thickness', () => {
  // Measured: distance from sampled points on the outer wall contour (offset by `wall`) to the
  // inner contour (outline + clearance), every ~0.25 mm along the edges and at every vertex.
  // Mitered tips are included: their distance to the inner polyline is still perpendicular to an edge.
  for (const id of ['cat', 'star']) {
    it(`${id}: outer wall contour is wall mm from the inner contour`, () => {
      const inner = offsetLargest(shape(id), P.clearance)
      const outer = offsetLargest(inner, P.wall)
      const samples = samplePolygon(outer, 0.25)
      expect(samples.length).toBeGreaterThan(200)
      let viaTip = 0
      for (const s of samples) {
        const m = wallError(s, inner, [P.wall])
        if (m.viaTip) viaTip++
        expect(m.error).toBeLessThan(0.05)
      }
      // Most samples are measured directly; only mitered tip wedges use the edge-line fallback.
      console.log(`${id}: ${viaTip} of ${samples.length} wall samples measured via the tip fallback`)
      expect(viaTip / samples.length).toBeLessThan(0.3)
    })

    it(`${id}: wall ring vertices in the mesh (z = flangeThickness) are wall or wall + flangeWidth away`, () => {
      const inner = offsetLargest(shape(id), P.clearance)
      const mesh = buildCutter(shape(id), P)
      const pos = mesh.positions
      let checked = 0
      for (let i = 0; i < pos.length; i += 3) {
        if (Math.abs(pos[i + 2]! - P.flangeThickness) > 1e-4) continue
        const m = wallError([pos[i]!, pos[i + 1]!] as Vec2, inner, [P.wall, P.wall + P.flangeWidth])
        expect(m.error).toBeLessThan(0.05)
        checked++
      }
      expect(checked).toBeGreaterThanOrEqual(20)
    })
  }

  it('miter joins keep the ear tips sharp (outer tip sticks out further than a round join)', () => {
    const star = shape('star')
    const miter = boundingBox(offsetLargest(star, 5, 'miter'))
    const round = boundingBox(offsetLargest(star, 5, 'round'))
    expect(miter.maxY).toBeGreaterThan(round.maxY + 1)
  })
})

describe('bounding box', () => {
  it('default cat head at 35 mm', () => {
    const mesh = buildCutter(shape('cat', 35), P)
    const r = analyzeMesh(mesh)
    const size = [r.max[0] - r.min[0], r.max[1] - r.min[1], r.max[2] - r.min[2]]
    console.log('cat 35 mm bounding box (mm):', size.map((v) => v.toFixed(3)).join(' x '))
    expect(size[0]).toBeCloseTo(47.6, 0)
    expect(Math.abs(size[0]! - 47.6)).toBeLessThan(0.5)
    expect(Math.abs(size[1]! - 45.4)).toBeLessThan(0.5)
    expect(size[2]).toBeCloseTo(14, 5)
  })
})

describe('watertight mesh', () => {
  for (const preset of SHAPE_PRESETS) {
    for (const width of [preset.defaultWidth, 25, 55]) {
      it(`${preset.id} at ${width} mm`, () => {
        const r = analyzeMesh(buildCutter(shape(preset.id, width), P))
        expect(r.badEdges).toBe(0)
        expect(r.volume).toBeGreaterThan(0)
        expect(r.max[2]).toBeCloseTo(P.height, 5)
        expect(r.min[2]).toBe(0)
      })
    }
  }

  it('handles zero flange width, zero clearance and no taper', () => {
    const r = analyzeMesh(buildCutter(shape('heart'), { ...P, flangeWidth: 0, clearance: 0, taper: 0 }))
    expect(r.badEdges).toBe(0)
    expect(r.volume).toBeGreaterThan(0)
  })

  it('rejects invalid parameters', () => {
    expect(() => buildCutter(shape('circle'), { ...P, edge: 2 })).toThrow(RangeError)
  })
})

describe('uniform scaling keeps the wall constant', () => {
  for (const width of [25, 55]) {
    it(`cat at ${width} mm has wall ${P.wall}`, () => {
      const cat = shape('cat', width)
      expect(boundingBox(cat).width).toBeCloseTo(width, 6)
      const inner = offsetLargest(cat, P.clearance)
      const outer = offsetLargest(inner, P.wall)
      for (const s of samplePolygon(outer, 0.3)) expect(wallError(s, inner, [P.wall]).error).toBeLessThan(0.05)
    })
  }
})
