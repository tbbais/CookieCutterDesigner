import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CUTTER_PARAMS } from '../src/config/defaults'
import { meshToBinarySTL } from '../src/export/stl'
import { buildCutter } from '../src/geometry/cutter'
import { initGeometry } from '../src/geometry/offset'
import { getPreset } from '../src/shapes/presets'

beforeAll(initGeometry)

describe('binary STL', () => {
  it('has an 80 byte header, a matching triangle count and 50 bytes per triangle', () => {
    const mesh = buildCutter(getPreset('cat').create(), DEFAULT_CUTTER_PARAMS)
    const buf = meshToBinarySTL(mesh)
    const view = new DataView(buf)
    const triangles = mesh.indices.length / 3
    expect(view.getUint32(80, true)).toBe(triangles)
    expect(buf.byteLength).toBe(84 + 50 * triangles)
  })

  it('writes unit normals and the right coordinates for a single triangle', () => {
    const buf = meshToBinarySTL({ positions: [0, 0, 0, 2, 0, 0, 0, 2, 0], indices: [0, 1, 2] })
    const view = new DataView(buf)
    expect(buf.byteLength).toBe(134)
    expect([84, 88, 92].map((o) => view.getFloat32(o, true))).toEqual([0, 0, 1])
    expect(view.getFloat32(84 + 12 + 12, true)).toBe(2)
  })
})
