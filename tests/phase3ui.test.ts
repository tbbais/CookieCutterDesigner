import JSZip from 'jszip'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildBatchExportZip, exportDownload, exportFileName, exportFiles, type ExportPart } from '../src/export/files'
import { initGeometry } from '../src/geometry/offset'
import { boundingBox } from '../src/geometry/outline'
import type { DetailLine, Mesh, Vec2 } from '../src/geometry/types'
import { customShapeFromPreset, mapDetailLines, resolveOutline, resolveOutlineWithTransform, type CustomShape } from '../src/shapes/customShape'
import { createBlobShape } from '../src/shapes/library'
import { getPreset } from '../src/shapes/presets'
import { parseCustomShape, parseProject, serializeProject } from '../src/shapes/projectFile'
import { layoutParts } from '../src/ui/layout'
import { buildParts, modeWarnings, prepareShape, resolveRibParams } from '../src/ui/model'
import { SETTINGS_KEY, defaultSettings, loadSettings, parseSettings } from '../src/ui/settings'
import { distToPolygon } from './helpers'

beforeAll(initGeometry)

const cube: Mesh = {
  positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1],
  indices: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
}
const part = (kind: ExportPart['kind']): ExportPart => ({ kind, mesh: cube })

describe('detail line transform', () => {
  const lShape: CustomShape = {
    id: 'l',
    name: 'L',
    mirror: false,
    cornerRadius: 0,
    source: 'drawn',
    points: [[0, 0], [30, 0], [30, 10], [10, 10], [10, 40], [0, 40]],
  }

  it('maps shape vertices onto the resolved outline (no rounding)', () => {
    for (const size of [{ width: 25 }, { height: 60 }]) {
      const { polygon, transform } = resolveOutlineWithTransform(lShape, size)
      const mapped = mapDetailLines([lShape.points as Vec2[]], transform)[0]!
      for (const p of mapped) expect(distToPolygon(p, polygon)).toBeLessThan(1e-6)
      const b = boundingBox(polygon)
      expect(b.minX + b.maxX).toBeCloseTo(0, 6)
    }
  })

  it('resolveOutline is unchanged', () => {
    const a = resolveOutline(lShape, { width: 25 })
    const b = resolveOutlineWithTransform(lShape, { width: 25 }).polygon
    expect(b).toEqual(a)
  })

  it('stays aligned with corner rounding and mirrored shapes', () => {
    const blob = { ...createBlobShape('b', 'b'), cornerRadius: 1.5 }
    const { polygon, transform } = resolveOutlineWithTransform(blob, { width: 40 })
    // The widest point of the egg (x = 17, y = 0) must lie on the outline after mapping.
    const [p] = mapDetailLines([[[17, 0], [14.5, -10]]], transform)[0]!
    expect(distToPolygon(p!, polygon)).toBeLessThan(0.3)
    const b = boundingBox(polygon)
    expect(p![0]).toBeCloseTo(b.maxX, 0)
  })

  it('scales lines with the size and prepareShape gives no lines for presets', () => {
    const shape: CustomShape = { ...lShape, details: [[[2, 2], [8, 30]]] }
    const a = prepareShape(shape, { width: 30 }, 0)
    const b = prepareShape(shape, { width: 60 }, 0)
    const len = (l: DetailLine) => Math.hypot(l[1]![0] - l[0]![0], l[1]![1] - l[0]![1])
    expect(len(b.lines[0]!)).toBeCloseTo(2 * len(a.lines[0]!), 6)
    expect(prepareShape(getPreset('heart'), { width: 40 }, 0).lines).toEqual([])
  })
})

describe('detail validation', () => {
  const base = { id: 'a', name: 'a', mirror: false, cornerRadius: 0, source: 'drawn', points: [[0, 0], [10, 0], [5, 8]] }

  it('accepts a missing field and valid lines', () => {
    expect(parseCustomShape(base)?.details).toBeUndefined()
    const s = parseCustomShape({ ...base, details: [[[1, 1], [2, 2], [3, 1]]] })
    expect(s?.details).toEqual([[[1, 1], [2, 2], [3, 1]]])
  })

  it('rejects malformed, short, huge or non-finite lines', () => {
    expect(parseCustomShape({ ...base, details: 'x' })).toBeNull()
    expect(parseCustomShape({ ...base, details: [[[1, 1]]] })).toBeNull()
    expect(parseCustomShape({ ...base, details: [[[1, 1], [2, 'a']]] })).toBeNull()
    expect(parseCustomShape({ ...base, details: [[[1, 1], [2, 1e9]]] })).toBeNull()
    expect(parseCustomShape({ ...base, details: Array.from({ length: 41 }, () => [[0, 0], [1, 1]]) })).toBeNull()
    expect(parseCustomShape({ ...base, details: [Array.from({ length: 201 }, (_, i) => [i, 0])] })).toBeNull()
  })

  it('round-trips through a project file', () => {
    const shape: CustomShape = { ...createBlobShape('x', 'x'), details: [[[1, 1], [4, 5]]] }
    const r = parseProject(serializeProject(defaultSettings('en'), [shape]), 'en')
    expect(r.ok && r.project.customShapes[0]!.details).toEqual([[[1, 1], [4, 5]]])
  })

  it('preset copies have no lines', () => {
    expect(customShapeFromPreset(getPreset('heart')).details).toBeUndefined()
  })
})

describe('settings of phase 3', () => {
  it('has defaults and loads old settings without the new fields', () => {
    const d = defaultSettings('en')
    expect(d.mode).toBe('cutter')
    expect(d.pusherEnabled).toBe(false)
    expect(d.exportFormat).toBe('stl')
    const old: Record<string, unknown> = { ...d }
    for (const k of ['mode', 'stamp', 'pusherEnabled', 'pusher', 'partView', 'ribs', 'exportFormat']) delete old[k]
    expect(parseSettings(old, 'en')).toEqual(d)
  })

  it('clamps and sanitizes the new fields', () => {
    const s = parseSettings(
      {
        mode: 'nope',
        exportFormat: '3mf',
        pusherEnabled: 'yes',
        partView: 'pusher',
        stamp: { blockWidth: 9999, blockHeight: 10, cavityDepth: 50, draftPerMm: -1, notchRadius: 'x' },
        pusher: { thickness: 0, handleDiameter: 1000, handleFit: 5 },
        ribs: { ribWidth: 99, headroom: -4, endType: 'square', wallOverlap: NaN },
      },
      'en',
    )
    expect(s.mode).toBe('cutter')
    expect(s.exportFormat).toBe('3mf')
    expect(s.pusherEnabled).toBe(false)
    expect(s.partView).toBe('pusher')
    expect(s.stamp.blockWidth).toBe(200)
    expect(s.stamp.cavityDepth).toBeLessThan(s.stamp.blockHeight)
    expect(s.stamp.draftPerMm).toBe(0)
    expect(s.stamp.notchRadius).toBe(defaultSettings('en').stamp.notchRadius)
    expect(s.pusher.thickness).toBe(1)
    expect(s.pusher.handleDiameter).toBe(40)
    expect(s.pusher.handleFit).toBe(1)
    expect(s.ribs).toMatchObject({ ribWidth: 3, headroom: 0.5, endType: 'square', wallOverlap: defaultSettings('en').ribs.wallOverlap })
  })

  it('persists through storage', () => {
    const data = new Map<string, string>()
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
    const s = { ...defaultSettings('en'), mode: 'stamp' as const, pusherEnabled: true, exportFormat: '3mf' as const }
    storage.setItem(SETTINGS_KEY, JSON.stringify(s))
    expect(loadSettings(storage, 'en')).toEqual(s)
  })

  it('keeps the rib height relative to the cutter height', () => {
    const ribs = defaultSettings('en').ribs
    expect(resolveRibParams(ribs, 14, 0.1).ribHeight).toBe(11)
    expect(resolveRibParams(ribs, 20, 0.1).ribHeight).toBe(17)
    expect(resolveRibParams(ribs, 2, 0.1).ribHeight).toBe(0.5)
  })
})

describe('export files', () => {
  it('names files', () => {
    expect(exportFileName('Mijn Hart', 40, 'stl')).toBe('mijn-hart_40mm.stl')
    expect(exportFileName('Heart', 32.5, 'stl', 'pusher')).toBe('heart_32.5mm_pusher.stl')
  })

  it('one STL per part, with suffixes only when needed', async () => {
    expect((await exportFiles([part('cutter')], 'Heart', 40, 'stl')).map((f) => f.name)).toEqual(['heart_40mm.stl'])
    expect((await exportFiles([part('cutter'), part('pusher')], 'Heart', 40, 'stl')).map((f) => f.name)).toEqual([
      'heart_40mm_cutter.stl',
      'heart_40mm_pusher.stl',
    ])
    expect((await exportFiles([part('stamp')], 'Heart', 40, 'stl')).map((f) => f.name)).toEqual(['heart_40mm_stamp.stl'])
  })

  it('one 3MF with every part', async () => {
    const files = await exportFiles([part('cutter'), part('pusher')], 'Heart', 40, '3mf')
    expect(files.map((f) => f.name)).toEqual(['heart_40mm.3mf'])
    const zip = await JSZip.loadAsync(files[0]!.data as Uint8Array)
    const xml = await zip.file('3D/3dmodel.model')!.async('string')
    expect(xml.match(/<object /g)).toHaveLength(2)
    expect((await exportFiles([part('stamp')], 'Heart', 40, '3mf'))[0]!.name).toBe('heart_40mm_stamp.3mf')
  })

  it('downloads a zip for several files and the plain file for one', async () => {
    const two = await exportDownload([part('cutter'), part('pusher')], 'Heart', 40, 'stl')
    expect(two.fileName).toBe('heart_40mm.zip')
    const zip = await JSZip.loadAsync(await two.blob.arrayBuffer())
    expect(Object.keys(zip.files).sort()).toEqual(['heart_40mm_cutter.stl', 'heart_40mm_pusher.stl'])
    const one = await exportDownload([part('stamp')], 'Heart', 40, '3mf')
    expect(one.fileName).toBe('heart_40mm_stamp.3mf')
  })

  it('batch zip respects mode and format', async () => {
    const s = { ...defaultSettings('en'), mode: 'stamp' as const }
    const src = getPreset('heart')
    const blob = await buildBatchExportZip([30, 40], 'Heart', (w) => buildParts(prepareShape(src, { width: w }, 0), s).parts, { format: '3mf' })
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    expect(Object.keys(zip.files).sort()).toEqual(['heart_30mm_stamp.3mf', 'heart_40mm_stamp.3mf'])
    const set = { ...defaultSettings('en'), pusherEnabled: true }
    const blob2 = await buildBatchExportZip([30], 'Heart', (w) => buildParts(prepareShape(src, { width: w }, 0), set).parts, { format: 'stl' })
    const zip2 = await JSZip.loadAsync(await blob2.arrayBuffer())
    expect(Object.keys(zip2.files).sort()).toEqual(['heart_30mm_cutter.stl', 'heart_30mm_pusher.stl'])
  })
})

describe('parts and layout', () => {
  it('builds the parts of each mode and the rib warnings', () => {
    const d = defaultSettings('en')
    const shape = prepareShape(getPreset('circle'), { width: 40 }, 0)
    expect(buildParts(shape, d).parts.map((p) => p.kind)).toEqual(['cutter'])
    expect(buildParts(shape, { ...d, pusherEnabled: true }).parts.map((p) => p.kind)).toEqual(['cutter', 'pusher'])
    const stamp = buildParts(shape, { ...d, mode: 'stamp' })
    expect(stamp.parts.map((p) => p.kind)).toEqual(['stamp'])
    expect(stamp.stamp!.blockWidth).toBeGreaterThanOrEqual(56)
    const outside = { ...shape, lines: [[[500, 500], [510, 500]] as DetailLine] }
    const w = modeWarnings(outside, d, buildParts(outside, d))
    expect(w.some((x) => x.code === 'ribsOutside')).toBe(true)
  })

  it('lays parts out side by side, centered', () => {
    const b = (minX: number, maxX: number) => ({ minX, maxX, minY: -5, maxY: 5, maxZ: 3 })
    const { offsets, total } = layoutParts([b(-20, 20), b(-15, 15)], 10)
    expect(total.minX).toBeCloseTo(-total.maxX, 9)
    expect(total.maxX - total.minX).toBeCloseTo(40 + 10 + 30, 9)
    // second part starts 10 mm after the first
    expect(-15 + offsets[1]![0] - (20 + offsets[0]![0])).toBeCloseTo(10, 9)
    expect(layoutParts([]).offsets).toEqual([])
  })
})
