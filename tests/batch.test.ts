import JSZip from 'jszip'
import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CUTTER_PARAMS as P } from '../src/config/defaults'
import { batchFileName, buildBatchZip, formatWidth, parseSizeList, slugifyName } from '../src/export/batch'
import { initGeometry, offsetLargest } from '../src/geometry/offset'
import { boundingBox } from '../src/geometry/outline'
import type { Mesh, Vec2 } from '../src/geometry/types'
import { resolveOutline } from '../src/shapes/customShape'
import { getPreset } from '../src/shapes/presets'
import { analyzeMesh, samplePolygon, wallError } from './helpers'

beforeAll(initGeometry)

function stlToMesh(buf: ArrayBuffer): Mesh {
  const view = new DataView(buf)
  const n = view.getUint32(80, true)
  const positions: number[] = []
  const indices: number[] = []
  const index = new Map<string, number>()
  let o = 84
  for (let t = 0; t < n; t++) {
    o += 12
    for (let v = 0; v < 3; v++) {
      const xyz = [view.getFloat32(o, true), view.getFloat32(o + 4, true), view.getFloat32(o + 8, true)]
      o += 12
      const key = xyz.map((c) => c.toFixed(5)).join(',')
      let i = index.get(key)
      if (i === undefined) {
        i = positions.length / 3
        index.set(key, i)
        positions.push(...xyz)
      }
      indices.push(i)
    }
    o += 2
  }
  return { positions, indices }
}

describe('parseSizeList', () => {
  it('splits on commas, semicolons and spaces, sorts and dedupes', () => {
    const r = parseSizeList('25, 30, 35 45;55, 30, 32.5mm')
    expect(r.sizes).toEqual([25, 30, 32.5, 35, 45, 55])
    expect(r.invalid).toEqual([])
  })
  it('reports invalid and out of range entries', () => {
    const r = parseSizeList('25, abc, -5, 0, 1000, 3e2, 40')
    expect(r.sizes).toEqual([25, 40])
    expect(r.invalid.map((i) => i.text)).toEqual(['abc', '-5', '0', '1000', '3e2'])
    expect(r.invalid.find((i) => i.text === '1000')!.reason).toBe('outOfRange')
    expect(r.invalid.find((i) => i.text === 'abc')!.reason).toBe('notANumber')
  })
  it('caps the number of sizes', () => {
    const r = parseSizeList(Array.from({ length: 40 }, (_, i) => 20 + i).join(' '))
    expect(r.sizes).toHaveLength(30)
    expect(r.invalid.filter((i) => i.reason === 'tooMany')).toHaveLength(10)
  })
  it('empty input gives nothing', () => {
    expect(parseSizeList('  ')).toEqual({ sizes: [], invalid: [] })
  })
})

describe('file names', () => {
  it('slugifies names and formats widths without trailing zeros', () => {
    expect(slugifyName('Kattenkop Ünï / 2!')).toBe('kattenkop-uni-2')
    expect(slugifyName('///')).toBe('cutter')
    expect(formatWidth(25)).toBe('25')
    expect(formatWidth(32.5)).toBe('32.5')
    expect(formatWidth(32.504)).toBe('32.5')
    expect(batchFileName('Cat Head', 32.5)).toBe('cat-head_32.5mm.stl')
  })
})

describe('buildBatchZip', () => {
  it('contains one watertight STL per size with the right file names, constant wall', async () => {
    const cat = getPreset('cat')
    const progress: number[] = []
    const blob = await buildBatchZip((w) => resolveOutline(cat, { width: w }), [25, 32.5, 55], P, 'Cat Head', {
      onProgress: (done, total) => progress.push(done * 10 + total),
    })
    expect(progress).toEqual([13, 23, 33])
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    expect(Object.keys(zip.files).sort()).toEqual(['cat-head_25mm.stl', 'cat-head_32.5mm.stl', 'cat-head_55mm.stl'])
    for (const width of [25, 32.5, 55]) {
      const buf = await zip.file(`cat-head_${width}mm.stl`)!.async('arraybuffer')
      const mesh = stlToMesh(buf)
      const r = analyzeMesh(mesh)
      expect(r.badEdges).toBe(0)
      expect(r.volume).toBeGreaterThan(0)
      // Inner opening is the outline + clearance; outer extent is that plus 2 * (wall + flange).
      const expected = width + 2 * P.clearance + 2 * (P.wall + P.flangeWidth)
      expect(Math.abs(r.max[0] - r.min[0] - expected)).toBeLessThan(1)
    }
  })

  it('wall stays 1.2 at 25 and 55 mm (outline scaled, offsets unchanged)', async () => {
    for (const width of [25, 55]) {
      const inner = offsetLargest(resolveOutline(getPreset('cat'), { width }), P.clearance)
      const outer = offsetLargest(inner, P.wall)
      for (const s of samplePolygon(outer, 0.3)) expect(wallError(s, inner, [P.wall]).error).toBeLessThan(0.05)
    }
    expect(P.wall).toBe(1.2)
  })

  it('accepts a plain polygon and scales it to each width', async () => {
    const square: Vec2[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    const blob = await buildBatchZip(square, [20, 40], P, 'sq')
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const a = stlToMesh(await zip.file('sq_20mm.stl')!.async('arraybuffer'))
    const b = stlToMesh(await zip.file('sq_40mm.stl')!.async('arraybuffer'))
    const wa = analyzeMesh(a).max[0] - analyzeMesh(a).min[0]
    const wb = analyzeMesh(b).max[0] - analyzeMesh(b).min[0]
    // Width grows by exactly the size difference: the wall and flange do not scale.
    expect(wb - wa).toBeCloseTo(20, 2)
    expect(boundingBox(square).width).toBe(2)
  })
})
