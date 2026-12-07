import { describe, expect, it } from 'vitest'
import { boundingBox, scaleToWidth, signedArea } from '../src/geometry/outline'
import { importSvgToWidth, parseSvgOutline } from '../src/shapes/svgImport'

const svg = (body: string, attrs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" ${attrs}>${body}</svg>`
const ok = (text: string, tolerance = 0.01) => {
  const r = parseSvgOutline(text, { tolerance })
  if (!r.ok) throw new Error(`expected ok, got ${r.error}`)
  return r.polygon
}
const err = (text: string) => {
  const r = parseSvgOutline(text, { tolerance: 0.01 })
  return r.ok ? 'ok' : r.error
}

describe('svg elements', () => {
  it('path with absolute M L H V Z, CCW and centered', () => {
    const p = ok(svg('<path d="M10 10 H50 V30 L10 30 Z"/>'))
    expect(p).toHaveLength(4)
    expect(signedArea(p)).toBeGreaterThan(0)
    const b = boundingBox(p)
    expect([b.width, b.height]).toEqual([40, 20])
    expect(b.minX).toBeCloseTo(-20)
    expect(b.minY).toBeCloseTo(-10)
  })

  it('relative commands give the same shape as absolute ones', () => {
    const a = ok(svg('<path d="M10 10 H50 V30 L10 30 Z"/>'))
    const r = ok(svg('<path d="m10 10 h40 v20 l-40 0 z"/>'))
    expect(boundingBox(r)).toEqual(boundingBox(a))
    expect(Math.abs(signedArea(r))).toBeCloseTo(800)
  })

  it('implicit lineto after M and compact numbers', () => {
    const p = ok(svg('<path d="M0,0 10,0 10,10-0,10z"/>'))
    expect(Math.abs(signedArea(p))).toBeCloseTo(100)
  })

  it('cubic, smooth cubic, quadratic and smooth quadratic curves', () => {
    const c = ok(svg('<path d="M0 0 C0 40 40 40 40 0 S80 -40 80 0 V-30 H0 Z"/>'), 0.05)
    expect(c.length).toBeGreaterThan(10)
    const q = ok(svg('<path d="M0 0 Q20 40 40 0 T80 0 V-30 H0 Z"/>'), 0.05)
    expect(q.length).toBeGreaterThan(10)
    expect(boundingBox(q).width).toBeCloseTo(80)
  })

  it('finer tolerance gives more points', () => {
    const d = '<path d="M0 50 C0 0 100 0 100 50 Z"/>'
    expect(ok(svg(d), 0.001).length).toBeGreaterThan(ok(svg(d), 1).length)
  })

  it('arcs: semicircle path, compact flags, area close to a circle', () => {
    const p = ok(svg('<path d="M0 50 a50 50 0 1 1 100 0 a50 50 0 1 1 -100 0 Z"/>'), 0.01)
    expect(Math.abs(signedArea(p))).toBeCloseTo(Math.PI * 2500, -1)
    const compact = ok(svg('<path d="M0 50a50 50 0 11100 0a50 50 0 11-100 0z"/>'), 0.01)
    expect(Math.abs(signedArea(compact))).toBeCloseTo(Math.PI * 2500, -1)
    expect(boundingBox(compact).width).toBeCloseTo(100, 1)
  })

  it('polygon, polyline closed by repeating the first point', () => {
    expect(ok(svg('<polygon points="0,0 10,0 10,10 0,10"/>'))).toHaveLength(4)
    expect(ok(svg('<polyline points="0,0 10,0 10,10 0,10 0,0"/>'))).toHaveLength(4)
  })

  it('rect, with and without rounded corners', () => {
    const sharp = ok(svg('<rect x="5" y="5" width="30" height="20"/>'))
    expect(sharp).toHaveLength(4)
    const round = ok(svg('<rect x="5" y="5" width="30" height="20" rx="5"/>'), 0.01)
    expect(round.length).toBeGreaterThan(20)
    expect(boundingBox(round).width).toBeCloseTo(30)
    expect(Math.abs(signedArea(round))).toBeCloseTo(600 - (4 - Math.PI) * 25, 0)
  })

  it('circle and ellipse', () => {
    const c = ok(svg('<circle cx="50" cy="50" r="20"/>'), 0.01)
    expect(boundingBox(c).width).toBeCloseTo(40, 1)
    expect(Math.abs(signedArea(c))).toBeCloseTo(Math.PI * 400, 0)
    const e = ok(svg('<ellipse cx="50" cy="50" rx="30" ry="10"/>'), 0.01)
    expect(boundingBox(e).width).toBeCloseTo(60, 1)
    expect(boundingBox(e).height).toBeCloseTo(20, 1)
  })
})

describe('transforms and orientation', () => {
  const tri = 'M0 0 L10 0 L5 20 Z' // apex at the bottom of the screen (y down) -> apex lower in svg means larger y

  it('flips the y axis: a point lower on screen ends up lower (smaller y) in our geometry', () => {
    const p = ok(svg(`<path d="${tri}"/>`))
    // apex (5, 20) is lowest on screen -> after flip it must be the lowest vertex
    const apex = p.reduce((a, b) => (b[1] < a[1] ? b : a))
    expect(apex[0]).toBeCloseTo(0)
    expect(boundingBox(p).height).toBeCloseTo(20)
  })

  it('translate and scale, nested groups', () => {
    const p = ok(svg(`<g transform="scale(2)"><g transform="translate(5 5)"><rect width="10" height="5" transform="scale(1 3)"/></g></g>`))
    const b = boundingBox(p)
    expect(b.width).toBeCloseTo(20)
    expect(b.height).toBeCloseTo(30)
  })

  it('rotate 90 degrees swaps width and height', () => {
    const p = ok(svg('<rect width="40" height="10" transform="rotate(90 20 5)"/>'))
    const b = boundingBox(p)
    expect(b.width).toBeCloseTo(10)
    expect(b.height).toBeCloseTo(40)
  })

  it('matrix transform', () => {
    const p = ok(svg('<rect width="10" height="10" transform="matrix(2 0 0 3 7 7)"/>'))
    const b = boundingBox(p)
    expect([b.width, b.height]).toEqual([20, 30])
  })

  it('rotate keeps absolute area; mirrored scale(-1 1) still returns CCW', () => {
    const p = ok(svg('<path d="M0 0 L10 0 L5 20 Z" transform="scale(-1 1)"/>'))
    expect(signedArea(p)).toBeCloseTo(100)
  })

  it('importSvgToWidth scales to mm', () => {
    const r = importSvgToWidth(svg('<circle cx="50" cy="50" r="20"/>'), 30, 0.02)
    expect(r.ok).toBe(true)
    if (r.ok) expect(boundingBox(r.polygon).width).toBeCloseTo(30, 6)
  })

  it('result works with scaleToWidth', () => {
    expect(boundingBox(scaleToWidth(ok(svg('<rect width="3" height="1"/>')), 60)).height).toBeCloseTo(20)
  })
})

describe('contour selection', () => {
  it('takes the closed subpath with the largest area, ignoring holes and other shapes', () => {
    const p = ok(
      svg(`<path d="M0 0 H100 V100 H0 Z M20 20 H80 V80 H20 Z"/><circle cx="50" cy="50" r="10"/><rect width="5" height="5"/>`),
    )
    expect(boundingBox(p).width).toBeCloseTo(100)
  })

  it('ignores open paths when a closed one exists', () => {
    const p = ok(svg('<path d="M0 0 L500 0 L500 500"/><rect width="10" height="10"/>'))
    expect(boundingBox(p).width).toBeCloseTo(10)
  })

  it('ignores content in defs', () => {
    const p = ok(svg('<defs><rect width="500" height="500"/></defs><rect width="10" height="10"/>'))
    expect(boundingBox(p).width).toBeCloseTo(10)
  })

  it('removes duplicate points', () => {
    const p = ok(svg('<polygon points="0,0 0,0 10,0 10,0 10,10 0,10 0,0"/>'))
    expect(p).toHaveLength(4)
  })
})

describe('error codes', () => {
  it('noShapes', () => {
    expect(err(svg(''))).toBe('noShapes')
    expect(err(svg('<text>hi</text>'))).toBe('noShapes')
    expect(err(svg('<path d=""/>'))).toBe('noShapes')
  })
  it('notClosed', () => {
    expect(err(svg('<path d="M0 0 L10 0 L10 10"/>'))).toBe('notClosed')
    expect(err(svg('<polyline points="0,0 10,0 10,10"/>'))).toBe('notClosed')
  })
  it('tooFewPoints', () => {
    expect(err(svg('<path d="M0 0 L10 0 Z"/>'))).toBe('tooFewPoints')
    expect(err(svg('<polygon points="0,0 5,5 5,5"/>'))).toBe('tooFewPoints')
  })
  it('parseError', () => {
    expect(err('not xml at all')).toBe('parseError')
    expect(err('<svg><g></svg>')).toBe('parseError')
    expect(err('<html><body/></html>')).toBe('parseError')
    expect(err(svg('<path d="M0 0 L10 x"/>'))).toBe('parseError')
    expect(err(svg('<path d="L0 0 L10 10 Z"/>'))).toBe('parseError')
    expect(err('')).toBe('parseError')
  })
})
