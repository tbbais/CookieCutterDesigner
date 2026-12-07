import { describe, expect, it } from 'vitest'
import { boundingBox, signedArea } from '../src/geometry/outline'
import { autoThreshold, binarize, downscaleImage, traceImage, type RgbaImage } from '../src/shapes/imageTrace'

/** White image with `inside(x, y)` pixels painted `fg` (default black). */
function makeImage(
  w: number,
  h: number,
  inside: (x: number, y: number) => boolean,
  opts: { bg?: number; fg?: number; alphaOnly?: boolean } = {},
): RgbaImage {
  const { bg = 255, fg = 0, alphaOnly = false } = opts
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const on = inside(x, y)
      const v = alphaOnly ? 0 : on ? fg : bg
      data[i] = data[i + 1] = data[i + 2] = v
      data[i + 3] = alphaOnly ? (on ? 255 : 0) : 255
    }
  }
  return { width: w, height: h, data }
}

const circle = (cx: number, cy: number, r: number) => (x: number, y: number) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r

describe('traceImage', () => {
  it('traces a filled circle with the right area and aspect ratio', () => {
    const r = 40
    const res = traceImage(makeImage(160, 120, circle(80, 60, r)), { blur: 0 })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.touchesBorder).toBe(false)
    expect(signedArea(res.polygon)).toBeGreaterThan(0)
    const b = boundingBox(res.polygon)
    expect(b.width / b.height).toBeGreaterThan(0.97)
    expect(b.width / b.height).toBeLessThan(1.03)
    expect(b.width).toBeGreaterThan(2 * r - 3)
    expect(b.width).toBeLessThan(2 * r + 3)
    expect(Math.abs(signedArea(res.polygon) - Math.PI * r * r) / (Math.PI * r * r)).toBeLessThan(0.04)
    expect(Math.abs(b.minX + b.maxX) + Math.abs(b.minY + b.maxY)).toBeLessThan(1e-6)
    expect(res.pixelSize).toEqual({ width: 160, height: 120 })
  })

  it('traces a square with few points', () => {
    const res = traceImage(makeImage(100, 100, (x, y) => x >= 20 && x < 70 && y >= 30 && y < 60), { blur: 0 })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const b = boundingBox(res.polygon)
    expect(b.width).toBeCloseTo(50, 0)
    expect(b.height).toBeCloseTo(30, 0)
    expect(res.polygon.length).toBeLessThanOrEqual(8)
  })

  it('flips Y: a triangle with its apex at the top of the image points up in the result', () => {
    // Image y down: wide at the bottom (y large), narrow at the top (y small).
    const tri = (x: number, y: number) => y >= 20 && y <= 80 && Math.abs(x - 50) <= (y - 20) / 2
    const res = traceImage(makeImage(100, 100, tri), { blur: 0 })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const b = boundingBox(res.polygon)
    const widthAt = (y: number) => {
      const xs = res.polygon.filter(([, py]) => Math.abs(py - y) < 6).map(([px]) => px)
      return Math.max(...xs) - Math.min(...xs)
    }
    expect(widthAt(b.maxY - 3)).toBeLessThan(widthAt(b.minY + 3)) // narrow at top, wide at bottom
    expect(signedArea(res.polygon)).toBeGreaterThan(0)
  })

  it('handles inverted colors: light shape on dark background', () => {
    const img = makeImage(100, 100, circle(50, 50, 25), { bg: 0, fg: 255 })
    expect(traceImage(img, { blur: 0 }).ok).toBe(true)
    const t = traceImage(img, { blur: 0 })
    // default: the dark background is the shape and touches the border
    expect(t.ok && t.touchesBorder).toBe(true)
    const inv = traceImage(img, { blur: 0, invert: true })
    expect(inv.ok).toBe(true)
    if (!inv.ok) return
    expect(inv.touchesBorder).toBe(false)
    expect(Math.abs(boundingBox(inv.polygon).width - 50)).toBeLessThanOrEqual(1.5)
  })

  it('uses alpha when asked', () => {
    // Black everywhere; only alpha tells the circle apart from the background.
    const img = makeImage(100, 100, circle(50, 50, 30), { alphaOnly: true })
    const r = traceImage(img, { blur: 0, useAlpha: true })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(Math.abs(boundingBox(r.polygon).width - 60)).toBeLessThanOrEqual(1.5)
    expect(r.touchesBorder).toBe(false)
    // without useAlpha the black RGB makes the whole image the shape
    const plain = traceImage(img, { blur: 0 })
    expect(plain.ok && plain.touchesBorder).toBe(true)
    // inverted + alpha: black pixels are never bright, so nothing is inside
    expect(traceImage(img, { blur: 0, useAlpha: true, invert: true })).toEqual({ ok: false, error: 'noShape' })
  })

  it('keeps the largest region when there are specks and holes', () => {
    const big = circle(60, 60, 35)
    const img = makeImage(160, 130, (x, y) => (big(x, y) && !circle(60, 60, 10)(x, y)) || circle(140, 20, 5)(x, y) || (x === 5 && y === 5))
    const res = traceImage(img, { blur: 0 })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const b = boundingBox(res.polygon)
    expect(b.width).toBeCloseTo(70, -0.5)
    // the hole is ignored: area is the full disc
    expect(signedArea(res.polygon)).toBeGreaterThan(Math.PI * 33 * 33)
  })

  it('survives noise with blur', () => {
    let seed = 7
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const base = makeImage(120, 120, circle(60, 60, 35))
    for (let i = 0; i < base.data.length; i += 4) {
      const n = (rnd() - 0.5) * 120
      base.data[i] = base.data[i + 1] = base.data[i + 2] = Math.min(255, Math.max(0, base.data[i]! + n))
    }
    const res = traceImage(base, { blur: 2, tolerance: 1.5 })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    const b = boundingBox(res.polygon)
    expect(b.width).toBeGreaterThan(66)
    expect(b.width).toBeLessThan(74)
  })

  it('flags a shape that touches the border', () => {
    const res = traceImage(makeImage(80, 80, (x) => x < 50), { blur: 0 })
    expect(res.ok && res.touchesBorder).toBe(true)
  })

  it('reports noShape for a blank image', () => {
    expect(traceImage(makeImage(40, 40, () => false), { blur: 0 })).toEqual({ ok: false, error: 'noShape' })
  })

  it('downscales large images before tracing', () => {
    const res = traceImage(makeImage(400, 200, circle(200, 100, 80)), { maxSize: 100, blur: 0 })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.pixelSize).toEqual({ width: 100, height: 50 })
    expect(boundingBox(res.polygon).width).toBeCloseTo(40, -0.5)
  })
})

describe('helpers', () => {
  it('downscaleImage keeps the aspect ratio and passes small images through', () => {
    const img = makeImage(300, 150, () => true)
    const d = downscaleImage(img, 100)
    expect([d.width, d.height]).toEqual([100, 50])
    expect(d.data.length).toBe(100 * 50 * 4)
    expect(d.data[0]).toBe(0)
    expect(downscaleImage(img, 512)).toBe(img)
    expect(downscaleImage(makeImage(10, 400, () => false), 100).width).toBe(3)
  })

  it('binarize gives a mask with the threshold semantics', () => {
    const img = makeImage(10, 10, (x) => x < 4)
    const m = binarize(img, { blur: 0 })
    expect(m.length).toBe(100)
    expect(m.reduce((a, b) => a + b, 0)).toBe(40)
    expect(binarize(img, { blur: 0, invert: true }).reduce((a, b) => a + b, 0)).toBe(60)
    expect(binarize(img, { blur: 0, threshold: 0 }).reduce((a, b) => a + b, 0)).toBe(0)
  })

  it('autoThreshold (Otsu) separates a bimodal image', () => {
    const img = makeImage(50, 50, circle(25, 25, 15), { bg: 220, fg: 40 })
    const t = autoThreshold(img)
    expect(t).toBeGreaterThan(40)
    expect(t).toBeLessThanOrEqual(220)
    expect(binarize(img, { blur: 0, threshold: t }).reduce((a, b) => a + b, 0)).toBe(
      binarize(img, { blur: 0, threshold: 128 }).reduce((a, b) => a + b, 0),
    )
  })
})
