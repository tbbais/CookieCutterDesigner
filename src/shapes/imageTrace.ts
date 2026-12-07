import { boundingBox, centerPolygon, dedupe, ensureCCW, signedArea } from '../geometry/outline'
import type { Polygon, Vec2 } from '../geometry/types'
import { simplifyClosed } from './customShape'

/** Minimal RGBA image, compatible with the DOM ImageData (so it is testable without a DOM). */
export interface RgbaImage {
  width: number
  height: number
  data: Uint8ClampedArray
}

export interface TraceOptions {
  /** 0..255. Default pixels with luminance < threshold are inside the shape. */
  threshold: number
  /** Bright shape on a dark background: pixels with luminance >= threshold are inside. */
  invert: boolean
  /** Transparent pixels (alpha < 128) are outside, with smooth edges. Use for PNGs with transparency. */
  useAlpha: boolean
  /** Box blur radius in px, 0..3, applied before tracing to reduce noise. */
  blur: number
  /** Images with a longer side are downscaled to this many px before tracing. 0 or Infinity disables. */
  maxSize: number
  /** Douglas-Peucker tolerance in working pixels. */
  tolerance: number
}

export const DEFAULT_TRACE_OPTIONS: TraceOptions = {
  threshold: 128,
  invert: false,
  useAlpha: false,
  blur: 1,
  maxSize: 512,
  tolerance: 1,
}

export type TraceResult =
  | {
      ok: true
      /** CCW, y up, centered on its bounding box, in working pixels (scale it to mm afterwards). */
      polygon: Polygon
      /** Size of the (possibly downscaled) image that was traced. */
      pixelSize: { width: number; height: number }
      /** The shape touches the image edge: usually the background was selected. Show a hint. */
      touchesBorder: boolean
    }
  | { ok: false; error: 'noShape' | 'tooFewPoints' }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

function luminance(d: Uint8ClampedArray, i: number): number {
  return 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!
}

/** Downscale (area average) so the longest side is at most `maxSize`; returns the input when already small. */
export function downscaleImage(img: RgbaImage, maxSize: number): RgbaImage {
  const longest = Math.max(img.width, img.height)
  if (!Number.isFinite(maxSize) || maxSize < 1 || longest <= maxSize) return img
  const f = maxSize / longest
  const w = Math.max(1, Math.round(img.width * f))
  const h = Math.max(1, Math.round(img.height * f))
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * img.height) / h)
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * img.height) / h))
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * img.width) / w)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * img.width) / w))
      let r = 0, g = 0, b = 0, a = 0, n = 0
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * img.width + sx) * 4
          r += img.data[i]!
          g += img.data[i + 1]!
          b += img.data[i + 2]!
          a += img.data[i + 3]!
          n++
        }
      }
      const o = (y * w + x) * 4
      out[o] = r / n
      out[o + 1] = g / n
      out[o + 2] = b / n
      out[o + 3] = a / n
    }
  }
  return { width: w, height: h, data: out }
}

function boxBlur(f: Float32Array, w: number, h: number, radius: number): Float32Array {
  const r = Math.round(clamp(radius, 0, 3))
  if (r === 0) return f
  const pass = (src: Float32Array, horizontal: boolean) => {
    const dst = new Float32Array(src.length)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0
        let n = 0
        for (let k = -r; k <= r; k++) {
          const xx = horizontal ? x + k : x
          const yy = horizontal ? y : y + k
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
          s += src[yy * w + xx]!
          n++
        }
        dst[y * w + x] = s / n
      }
    }
    return dst
  }
  return pass(pass(f, true), false)
}

/**
 * Signed "inside-ness" per pixel: > 0 is inside the shape, <= 0 outside. Grayscale distance to the
 * threshold (-255..255), limited by alpha when `useAlpha`.
 */
export function insideField(img: RgbaImage, opts: Partial<TraceOptions> = {}): Float32Array {
  const o = { ...DEFAULT_TRACE_OPTIONS, ...opts }
  const n = img.width * img.height
  const f = new Float32Array(n)
  for (let p = 0; p < n; p++) {
    const i = p * 4
    // Half-step offset so a pixel exactly on the threshold counts as inside (dark) / outside (inverted).
    let v = o.invert ? luminance(img.data, i) - o.threshold + 0.5 : o.threshold - luminance(img.data, i) - 0.5
    if (o.useAlpha) v = Math.min(v, img.data[i + 3]! - 127.5)
    f[p] = v
  }
  return boxBlur(f, img.width, img.height, o.blur)
}

/** Binarized preview mask (1 = inside), same size as the image (no downscaling). */
export function binarize(img: RgbaImage, opts: Partial<TraceOptions> = {}): Uint8Array {
  const f = insideField(img, opts)
  const m = new Uint8Array(f.length)
  for (let i = 0; i < f.length; i++) m[i] = f[i]! > 0 ? 1 : 0
  return m
}

/**
 * Otsu's method on luminance. Returns a threshold for the default semantics (inside = luminance < threshold)
 * that separates the two classes; for ties the middle of the plateau is used. With `useAlpha`, transparent
 * pixels are ignored.
 */
export function autoThreshold(img: RgbaImage, useAlpha = false): number {
  const hist = new Array<number>(256).fill(0)
  let total = 0
  for (let p = 0; p < img.width * img.height; p++) {
    const i = p * 4
    if (useAlpha && img.data[i + 3]! < 128) continue
    hist[clamp(Math.round(luminance(img.data, i)), 0, 255)]!++
    total++
  }
  if (total === 0) return 128
  let sumAll = 0
  for (let t = 0; t < 256; t++) sumAll += t * hist[t]!
  let w0 = 0
  let sum0 = 0
  let best = -1
  let first = 0
  let last = 0
  for (let t = 0; t < 255; t++) {
    w0 += hist[t]!
    sum0 += t * hist[t]!
    const w1 = total - w0
    if (w0 === 0 || w1 === 0) continue
    const m0 = sum0 / w0
    const m1 = (sumAll - sum0) / w1
    const between = w0 * w1 * (m0 - m1) ** 2
    if (between > best + 1e-9) {
      best = between
      first = last = t
    } else if (Math.abs(between - best) <= 1e-9) {
      last = t
    }
  }
  if (best < 0) return 128
  return clamp(Math.round((first + last) / 2) + 1, 1, 255)
}

// ---------- marching squares ----------

// Cell corners: a = (x,y), b = (x+1,y), c = (x+1,y+1), d = (x,y+1) (image coordinates, y down).
// Edges: T = a-b, R = b-c, B = d-c, L = a-d. Segments run with the inside on a fixed side, so every
// contour edge has exactly one outgoing and one incoming segment and loops close.
type EdgeName = 'T' | 'R' | 'B' | 'L'
const SEGMENTS: Record<number, [EdgeName, EdgeName][]> = {
  1: [['T', 'L']],
  2: [['R', 'T']],
  3: [['R', 'L']],
  4: [['B', 'R']],
  6: [['B', 'T']],
  7: [['B', 'L']],
  8: [['L', 'B']],
  9: [['T', 'B']],
  11: [['R', 'B']],
  12: [['L', 'R']],
  13: [['T', 'R']],
  14: [['L', 'T']],
}

/** Closed contours (image coordinates, y down) of the field at level 0 with linear interpolation. */
function marchingSquares(f: Float32Array, w: number, h: number): Vec2[][] {
  const next = new Map<number, number>()
  // Edge ids: horizontal edge from (x,y) to (x+1,y) = (y*w+x)*2, vertical from (x,y) to (x,y+1) = +1.
  const edgeId = (name: EdgeName, x: number, y: number) =>
    name === 'T' ? (y * w + x) * 2 : name === 'B' ? ((y + 1) * w + x) * 2 : name === 'L' ? (y * w + x) * 2 + 1 : (y * w + x + 1) * 2 + 1
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const va = f[y * w + x]!
      const vb = f[y * w + x + 1]!
      const vc = f[(y + 1) * w + x + 1]!
      const vd = f[(y + 1) * w + x]!
      const c = (va > 0 ? 1 : 0) | (vb > 0 ? 2 : 0) | (vc > 0 ? 4 : 0) | (vd > 0 ? 8 : 0)
      if (c === 0 || c === 15) continue
      let segs = SEGMENTS[c]
      if (c === 5 || c === 10) {
        const centerIn = (va + vb + vc + vd) / 4 > 0
        segs =
          c === 5
            ? centerIn
              ? [['R', 'T'], ['L', 'B']]
              : [['T', 'L'], ['B', 'R']]
            : centerIn
              ? [['L', 'T'], ['R', 'B']]
              : [['R', 'T'], ['L', 'B']]
      }
      for (const [from, to] of segs!) next.set(edgeId(from, x, y), edgeId(to, x, y))
    }
  }
  const pointOf = (id: number): Vec2 => {
    const vertical = id % 2 === 1
    const p = (id - (vertical ? 1 : 0)) / 2
    const x = p % w
    const y = (p - x) / w
    const x2 = vertical ? x : x + 1
    const y2 = vertical ? y + 1 : y
    const v0 = f[y * w + x]!
    const v1 = f[y2 * w + x2]!
    const t = v0 === v1 ? 0.5 : clamp(v0 / (v0 - v1), 0, 1)
    return [x + (x2 - x) * t, y + (y2 - y) * t]
  }
  const contours: Vec2[][] = []
  while (next.size) {
    const start = next.keys().next().value as number
    const loop: Vec2[] = []
    let id = start
    for (;;) {
      loop.push(pointOf(id))
      const n = next.get(id)
      next.delete(id)
      if (n === undefined) break
      id = n
      if (id === start) break
    }
    if (loop.length >= 3) contours.push(loop)
  }
  return contours
}

/**
 * Trace the outermost (largest) shape of a photo. Smaller regions and holes are ignored.
 * The polygon is in working pixels, y up, CCW, centered; scale it to mm afterwards (scaleToWidth).
 */
export function traceImage(image: RgbaImage, options: Partial<TraceOptions> = {}): TraceResult {
  const o = { ...DEFAULT_TRACE_OPTIONS, ...options }
  const img = downscaleImage(image, o.maxSize)
  const { width: w, height: h } = img
  if (w < 1 || h < 1) return { ok: false, error: 'noShape' }

  const inner = insideField(img, o)
  let touchesBorder = false
  // Pad with one outside pixel so every contour closes.
  const pw = w + 2
  const ph = h + 2
  const f = new Float32Array(pw * ph).fill(-1)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = inner[y * w + x]!
      f[(y + 1) * pw + x + 1] = v
      if (v > 0 && (x === 0 || y === 0 || x === w - 1 || y === h - 1)) touchesBorder = true
    }
  }

  let best: Vec2[] | null = null
  let bestArea = 0
  for (const c of marchingSquares(f, pw, ph)) {
    const a = Math.abs(signedArea(c))
    if (a > bestArea) {
      bestArea = a
      best = c
    }
  }
  if (!best || bestArea < 1) return { ok: false, error: 'noShape' }

  // Image y is down, geometry y is up; shift back by the padding.
  const flipped: Polygon = best.map(([x, y]) => [x - 1, h - (y - 1)] as Vec2)
  const simplified = ensureCCW(dedupe(simplifyClosed(ensureCCW(dedupe(flipped)), Math.max(0, o.tolerance))))
  if (simplified.length < 3 || boundingBox(simplified).width === 0 || boundingBox(simplified).height === 0) {
    return { ok: false, error: 'tooFewPoints' }
  }
  return { ok: true, polygon: centerPolygon(simplified), pixelSize: { width: w, height: h }, touchesBorder }
}
