import { beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_CUTTER_PARAMS as P } from '../src/config/defaults'
import { getPrinter, DEFAULT_PRINTER_ID } from '../src/config/printers'
import { initGeometry } from '../src/geometry/offset'
import { scaleToWidth } from '../src/geometry/outline'
import { analyzeOutline, getWarnings, type OutlineInfo } from '../src/geometry/warnings'
import { getPreset } from '../src/shapes/presets'

const printer = getPrinter(DEFAULT_PRINTER_ID)
const okOutline: OutlineInfo = { width: 35, height: 33, minFeatureWidth: null }
const codes = (params = P, outline = okOutline, pr = printer) => getWarnings(params, outline, pr).map((w) => w.code)

beforeAll(initGeometry)

describe('getWarnings', () => {
  it('has no warnings for the defaults', () => {
    expect(codes()).toEqual([])
  })
  it('flags a thin wall and a non-multiple wall with suggestions', () => {
    const w = getWarnings({ ...P, wall: 0.7 }, okOutline, printer)
    expect(w.map((x) => x.code)).toEqual(['wallTooThin', 'wallNotMultiple'])
    expect(w[1]).toMatchObject({ suggestions: [0.4, 0.8] })
  })
  it('flags height, bed overflow and narrow features', () => {
    expect(codes({ ...P, height: 25 })).toEqual(['heightTooHigh'])
    expect(codes(P, { width: 300, height: 30, minFeatureWidth: null })).toEqual(['exceedsBed'])
    expect(codes(P, { ...okOutline, minFeatureWidth: 0.6 })).toEqual(['featureTooNarrow'])
  })
  it('uses the printer line width', () => {
    expect(codes({ ...P, wall: 1.0 }, okOutline, getPrinter('generic-0.6'))).toEqual(['wallTooThin', 'wallNotMultiple'])
  })
})

describe('analyzeOutline', () => {
  it('finds no narrow feature in a circle and a narrow one in a thin sliver', () => {
    expect(analyzeOutline(getPreset('circle').create()).minFeatureWidth).toBeNull()
    const sliver = [[0, 0], [30, 0], [30, 0.5], [0, 0.5]] as [number, number][]
    const w = analyzeOutline(sliver).minFeatureWidth
    expect(w).not.toBeNull()
    expect(w!).toBeLessThan(1)
  })
  it('reports the cat head result', () => {
    const info = analyzeOutline(scaleToWidth(getPreset('cat').create(), 35))
    console.log('cat 35 mm outline info:', info)
    expect(info.width).toBeCloseTo(35, 6)
  })
})
