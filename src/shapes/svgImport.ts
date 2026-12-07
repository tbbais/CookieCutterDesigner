import { centerPolygon, dedupe, ensureCCW, signedArea } from '../geometry/outline'
import type { Polygon, Vec2 } from '../geometry/types'

/**
 * SVG outline import without DOM or dependencies (works in browser, workers and Vitest).
 *
 * Handles path (M L H V C S Q T A Z, absolute and relative), polygon, polyline, rect (with rx/ry),
 * circle and ellipse, transform attributes (matrix, translate, scale, rotate, skewX, skewY, nested groups).
 * Not supported: use, clip paths, CSS styles, percentages. Content in defs/symbol/clipPath/mask is ignored.
 */

export type SvgImportErrorCode = 'noShapes' | 'notClosed' | 'tooFewPoints' | 'parseError'

export type SvgImportResult = { ok: true; polygon: Polygon } | { ok: false; error: SvgImportErrorCode }

export interface SvgImportOptions {
  /**
   * Maximum deviation of the flattened curves from the true curve, in SVG user units of the root
   * element (after transforms, before any scaling to mm). If you scale to mm afterwards, pass
   * toleranceMm / scale, or use importSvgToWidth which does that for you.
   */
  tolerance: number
}

/** Affine matrix [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f. */
type Matrix = readonly [number, number, number, number, number, number]
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ]
}

function apply(m: Matrix, p: Vec2): Vec2 {
  return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]]
}

const NUMBER_RE = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g

function numbers(s: string): number[] {
  return (s.match(NUMBER_RE) ?? []).map(Number)
}

export function parseTransform(value: string | undefined): Matrix {
  let m = IDENTITY
  if (!value) return m
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g
  for (const match of value.matchAll(re)) {
    const a = numbers(match[2]!)
    const rad = (deg: number) => (deg * Math.PI) / 180
    let t: Matrix = IDENTITY
    switch (match[1]) {
      case 'matrix':
        if (a.length === 6) t = a as unknown as Matrix
        break
      case 'translate':
        t = [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0]
        break
      case 'scale':
        t = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0]
        break
      case 'rotate': {
        const c = Math.cos(rad(a[0] ?? 0))
        const s = Math.sin(rad(a[0] ?? 0))
        const [cx, cy] = [a[1] ?? 0, a[2] ?? 0]
        t = [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy]
        break
      }
      case 'skewX':
        t = [1, 0, Math.tan(rad(a[0] ?? 0)), 1, 0, 0]
        break
      case 'skewY':
        t = [1, Math.tan(rad(a[0] ?? 0)), 0, 1, 0, 0]
        break
    }
    m = multiply(m, t)
  }
  return m
}

// ---------- curves ----------

type Cubic = readonly [Vec2, Vec2, Vec2, Vec2]

function distToChord(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len = Math.hypot(dx, dy)
  if (len < 1e-12) return Math.hypot(p[0] - a[0], p[1] - a[1])
  return Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / len
}

/** Append the cubic (without its start point) as line segments, deviation <= tol. */
function flattenCubic(c: Cubic, tol: number, out: Vec2[], depth = 0): void {
  const [p0, p1, p2, p3] = c
  if (depth >= 16 || Math.max(distToChord(p1, p0, p3), distToChord(p2, p0, p3)) <= tol) {
    out.push(p3)
    return
  }
  const mid = (a: Vec2, b: Vec2): Vec2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const p01 = mid(p0, p1)
  const p12 = mid(p1, p2)
  const p23 = mid(p2, p3)
  const a = mid(p01, p12)
  const b = mid(p12, p23)
  const m = mid(a, b)
  flattenCubic([p0, p01, a, m], tol, out, depth + 1)
  flattenCubic([m, b, p23, p3], tol, out, depth + 1)
}

function quadToCubic(p0: Vec2, q: Vec2, p2: Vec2): Cubic {
  return [
    p0,
    [p0[0] + (2 / 3) * (q[0] - p0[0]), p0[1] + (2 / 3) * (q[1] - p0[1])],
    [p2[0] + (2 / 3) * (q[0] - p2[0]), p2[1] + (2 / 3) * (q[1] - p2[1])],
    p2,
  ]
}

/** SVG elliptical arc (endpoint form) to cubic segments, in the local coordinate system. */
function arcToCubics(p0: Vec2, rxIn: number, ryIn: number, rotDeg: number, large: boolean, sweep: boolean, p1: Vec2): Cubic[] {
  let rx = Math.abs(rxIn)
  let ry = Math.abs(ryIn)
  if ((p0[0] === p1[0] && p0[1] === p1[1]) || rx === 0 || ry === 0) return [[p0, p0, p1, p1]]
  const phi = (rotDeg * Math.PI) / 180
  const cosP = Math.cos(phi)
  const sinP = Math.sin(phi)
  const dx = (p0[0] - p1[0]) / 2
  const dy = (p0[1] - p1[1]) / 2
  const x1 = cosP * dx + sinP * dy
  const y1 = -sinP * dx + cosP * dy
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
  if (lambda > 1) {
    rx *= Math.sqrt(lambda)
    ry *= Math.sqrt(lambda)
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den))
  const cxp = (k * rx * y1) / ry
  const cyp = (-k * ry * x1) / rx
  const cx = cosP * cxp - sinP * cyp + (p0[0] + p1[0]) / 2
  const cy = sinP * cxp + cosP * cyp + (p0[1] + p1[1]) / 2
  const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  const theta1 = angle(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry)
  let dTheta = angle((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry)
  if (!sweep && dTheta > 0) dTheta -= 2 * Math.PI
  if (sweep && dTheta < 0) dTheta += 2 * Math.PI

  const n = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2) - 1e-9))
  const step = dTheta / n
  const t = (4 / 3) * Math.tan(step / 4)
  const pt = (a: number): Vec2 => [
    cx + rx * Math.cos(a) * cosP - ry * Math.sin(a) * sinP,
    cy + rx * Math.cos(a) * sinP + ry * Math.sin(a) * cosP,
  ]
  const deriv = (a: number): Vec2 => [
    -rx * Math.sin(a) * cosP - ry * Math.cos(a) * sinP,
    -rx * Math.sin(a) * sinP + ry * Math.cos(a) * cosP,
  ]
  const out: Cubic[] = []
  for (let i = 0; i < n; i++) {
    const a0 = theta1 + i * step
    const a1 = a0 + step
    const s = i === 0 ? p0 : pt(a0)
    const e = i === n - 1 ? p1 : pt(a1)
    const d0 = deriv(a0)
    const d1 = deriv(a1)
    out.push([s, [s[0] + t * d0[0], s[1] + t * d0[1]], [e[0] - t * d1[0], e[1] - t * d1[1]], e])
  }
  return out
}

// ---------- subpaths ----------

interface Subpath {
  points: Vec2[]
  closed: boolean
}

class PathBuilder {
  subpaths: Subpath[] = []
  constructor(
    private readonly m: Matrix,
    private readonly tol: number,
  ) {}
  private cur: Subpath | null = null

  /** Points are given in local coordinates and transformed here; the flattening runs in output space. */
  moveTo(p: Vec2): void {
    this.cur = { points: [apply(this.m, p)], closed: false }
    this.subpaths.push(this.cur)
  }
  lineTo(p: Vec2): void {
    this.cur?.points.push(apply(this.m, p))
  }
  cubicTo(c: Cubic): void {
    if (!this.cur) return
    const start = this.cur.points[this.cur.points.length - 1]!
    flattenCubic([start, apply(this.m, c[1]), apply(this.m, c[2]), apply(this.m, c[3])], this.tol, this.cur.points)
  }
  close(): void {
    if (this.cur) this.cur.closed = true
  }
}

class Parser {
  i = 0
  constructor(readonly s: string) {}
  skip(): void {
    while (this.i < this.s.length && /[\s,]/.test(this.s[this.i]!)) this.i++
  }
  /** Next command letter, or null at the end. */
  command(): string | null {
    this.skip()
    const c = this.s[this.i]
    if (c !== undefined && /[A-Za-z]/.test(c)) {
      this.i++
      return c
    }
    return null
  }
  hasNumber(): boolean {
    this.skip()
    return this.i < this.s.length && /[+\-.\d]/.test(this.s[this.i]!)
  }
  number(): number {
    this.skip()
    const re = new RegExp(NUMBER_RE.source, 'y')
    re.lastIndex = this.i
    const m = re.exec(this.s)
    if (!m) throw new Error('number expected')
    this.i = re.lastIndex
    return Number(m[0])
  }
  flag(): boolean {
    this.skip()
    const c = this.s[this.i]
    if (c !== '0' && c !== '1') throw new Error('flag expected')
    this.i++
    return c === '1'
  }
}

function parsePath(d: string, pb: PathBuilder): void {
  const p = new Parser(d)
  let cmd = p.command()
  let cur: Vec2 = [0, 0]
  let start: Vec2 = [0, 0]
  let lastCubicCtrl: Vec2 | null = null
  let lastQuadCtrl: Vec2 | null = null
  if (cmd !== null && cmd !== 'M' && cmd !== 'm') throw new Error('path must start with M')
  while (cmd !== null) {
    const rel = cmd === cmd.toLowerCase()
    const up = cmd.toUpperCase()
    const ox = rel ? cur[0] : 0
    const oy = rel ? cur[1] : 0
    if (up === 'Z') {
      pb.close()
      cur = start
      lastCubicCtrl = lastQuadCtrl = null
      cmd = p.command()
      continue
    }
    let first = true
    // A command letter may be followed by several coordinate sets.
    do {
      const ax = rel ? cur[0] : 0
      const ay = rel ? cur[1] : 0
      let nextCubic: Vec2 | null = null
      let nextQuad: Vec2 | null = null
      switch (up) {
        case 'M': {
          const pt: Vec2 = [p.number() + ox, p.number() + oy]
          if (first) {
            pb.moveTo(pt)
            start = pt
          } else pb.lineTo(pt) // extra pairs after M are implicit L
          cur = pt
          break
        }
        case 'L': {
          cur = [p.number() + ax, p.number() + ay]
          pb.lineTo(cur)
          break
        }
        case 'H': {
          cur = [p.number() + ax, cur[1]]
          pb.lineTo(cur)
          break
        }
        case 'V': {
          cur = [cur[0], p.number() + ay]
          pb.lineTo(cur)
          break
        }
        case 'C': {
          const c1: Vec2 = [p.number() + ax, p.number() + ay]
          const c2: Vec2 = [p.number() + ax, p.number() + ay]
          const e: Vec2 = [p.number() + ax, p.number() + ay]
          pb.cubicTo([cur, c1, c2, e])
          cur = e
          nextCubic = c2
          break
        }
        case 'S': {
          const c1: Vec2 = lastCubicCtrl ? [2 * cur[0] - lastCubicCtrl[0], 2 * cur[1] - lastCubicCtrl[1]] : cur
          const c2: Vec2 = [p.number() + ax, p.number() + ay]
          const e: Vec2 = [p.number() + ax, p.number() + ay]
          pb.cubicTo([cur, c1, c2, e])
          cur = e
          nextCubic = c2
          break
        }
        case 'Q': {
          const q: Vec2 = [p.number() + ax, p.number() + ay]
          const e: Vec2 = [p.number() + ax, p.number() + ay]
          pb.cubicTo(quadToCubic(cur, q, e))
          cur = e
          nextQuad = q
          break
        }
        case 'T': {
          const q: Vec2 = lastQuadCtrl ? [2 * cur[0] - lastQuadCtrl[0], 2 * cur[1] - lastQuadCtrl[1]] : cur
          const e: Vec2 = [p.number() + ax, p.number() + ay]
          pb.cubicTo(quadToCubic(cur, q, e))
          cur = e
          nextQuad = q
          break
        }
        case 'A': {
          const rx = p.number()
          const ry = p.number()
          const rot = p.number()
          const large = p.flag()
          const sweep = p.flag()
          const e: Vec2 = [p.number() + ax, p.number() + ay]
          for (const c of arcToCubics(cur, rx, ry, rot, large, sweep, e)) pb.cubicTo(c)
          cur = e
          break
        }
        default:
          throw new Error(`unknown path command ${cmd}`)
      }
      lastCubicCtrl = nextCubic
      lastQuadCtrl = nextQuad
      first = false
    } while (p.hasNumber())
    cmd = p.command()
  }
}

// ---------- minimal XML scan ----------

interface Tag {
  name: string
  attrs: Record<string, string>
}

const SKIPPED = new Set(['defs', 'symbol', 'clippath', 'mask', 'pattern', 'marker', 'metadata', 'title', 'desc', 'style', 'script'])

/** Calls `visit` for each shape element with the accumulated transform. Throws on malformed markup. */
function walk(text: string, visit: (tag: Tag, m: Matrix) => void): void {
  const src = text.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
  const tagRe = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g
  const attrRe = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  const stack: { name: string; m: Matrix; skip: boolean }[] = []
  let sawSvg = false
  for (const t of src.matchAll(tagRe)) {
    const name = t[2]!.replace(/^.*:/, '').toLowerCase()
    if (t[1]) {
      const top = stack.pop()
      if (!top || top.name !== name) throw new Error('mismatched tags')
      continue
    }
    const attrs: Record<string, string> = {}
    for (const a of t[3]!.matchAll(attrRe)) attrs[a[1]!.replace(/^.*:/, '')] = a[2] ?? a[3] ?? ''
    const parent = stack[stack.length - 1]
    const skip = (parent?.skip ?? false) || SKIPPED.has(name)
    const m = multiply(parent?.m ?? IDENTITY, parseTransform(attrs.transform))
    if (name === 'svg') sawSvg = true
    else if (!sawSvg) throw new Error('not an svg')
    if (!skip && attrs.display !== 'none') visit({ name, attrs }, m)
    if (!t[4]) stack.push({ name, m, skip })
  }
  if (!sawSvg || stack.length > 0) throw new Error('unbalanced svg')
}

function len(v: string | undefined, fallback = 0): number {
  const n = v === undefined ? NaN : parseFloat(v)
  return Number.isFinite(n) ? n : fallback
}

function shapeToPath(tag: Tag, pb: PathBuilder): void {
  const a = tag.attrs
  switch (tag.name) {
    case 'path':
      if (a.d) parsePath(a.d, pb)
      break
    case 'polygon':
    case 'polyline': {
      const n = numbers(a.points ?? '')
      if (n.length < 4) break
      pb.moveTo([n[0]!, n[1]!])
      for (let i = 2; i + 1 < n.length; i += 2) pb.lineTo([n[i]!, n[i + 1]!])
      if (tag.name === 'polygon') pb.close()
      break
    }
    case 'rect': {
      const [x, y, w, h] = [len(a.x), len(a.y), len(a.width), len(a.height)]
      if (!(w > 0 && h > 0)) break
      let rx = len(a.rx, NaN)
      let ry = len(a.ry, NaN)
      if (Number.isNaN(rx)) rx = Number.isNaN(ry) ? 0 : ry
      if (Number.isNaN(ry)) ry = rx
      rx = Math.min(Math.max(rx, 0), w / 2)
      ry = Math.min(Math.max(ry, 0), h / 2)
      if (rx === 0 || ry === 0) {
        pb.moveTo([x, y])
        pb.lineTo([x + w, y])
        pb.lineTo([x + w, y + h])
        pb.lineTo([x, y + h])
      } else {
        pb.moveTo([x + rx, y])
        pb.lineTo([x + w - rx, y])
        for (const c of arcToCubics([x + w - rx, y], rx, ry, 0, false, true, [x + w, y + ry])) pb.cubicTo(c)
        pb.lineTo([x + w, y + h - ry])
        for (const c of arcToCubics([x + w, y + h - ry], rx, ry, 0, false, true, [x + w - rx, y + h])) pb.cubicTo(c)
        pb.lineTo([x + rx, y + h])
        for (const c of arcToCubics([x + rx, y + h], rx, ry, 0, false, true, [x, y + h - ry])) pb.cubicTo(c)
        pb.lineTo([x, y + ry])
        for (const c of arcToCubics([x, y + ry], rx, ry, 0, false, true, [x + rx, y])) pb.cubicTo(c)
      }
      pb.close()
      break
    }
    case 'circle':
    case 'ellipse': {
      const cx = len(a.cx)
      const cy = len(a.cy)
      const rx = tag.name === 'circle' ? len(a.r) : len(a.rx)
      const ry = tag.name === 'circle' ? rx : len(a.ry)
      if (!(rx > 0 && ry > 0)) break
      pb.moveTo([cx + rx, cy])
      for (const c of arcToCubics([cx + rx, cy], rx, ry, 0, false, true, [cx - rx, cy])) pb.cubicTo(c)
      for (const c of arcToCubics([cx - rx, cy], rx, ry, 0, false, true, [cx + rx, cy])) pb.cubicTo(c)
      pb.close()
      break
    }
  }
}

const SHAPE_TAGS = new Set(['path', 'polygon', 'polyline', 'rect', 'circle', 'ellipse'])

/**
 * Parse an SVG and return its outermost closed contour: the closed subpath with the largest absolute
 * area. The result is deduplicated, counter-clockwise, y up (the SVG y axis is flipped), centered on
 * its bounding box and still in SVG units: scale it to mm with scaleToWidth/scaleToHeight.
 */
export function parseSvgOutline(svgText: string, options: SvgImportOptions): SvgImportResult {
  const tol = options.tolerance > 0 ? options.tolerance : 0.01
  const subpaths: Subpath[] = []
  let seenShape = false
  try {
    walk(svgText, (tag, m) => {
      if (!SHAPE_TAGS.has(tag.name)) return
      seenShape = true
      const pb = new PathBuilder(m, tol)
      shapeToPath(tag, pb)
      subpaths.push(...pb.subpaths)
    })
  } catch {
    return { ok: false, error: 'parseError' }
  }
  if (!seenShape) return { ok: false, error: 'noShapes' }

  const isClosed = (s: Subpath) => {
    if (s.closed) return true
    const a = s.points[0]!
    const b = s.points[s.points.length - 1]!
    return s.points.length > 2 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9 * Math.max(1, Math.abs(a[0]) + Math.abs(a[1]))
  }
  const nonEmpty = subpaths.filter((s) => s.points.length > 1)
  if (nonEmpty.length === 0) return { ok: false, error: 'noShapes' }
  const closed = nonEmpty.filter(isClosed)
  if (closed.length === 0) return { ok: false, error: 'notClosed' }

  let best: Polygon | null = null
  let bestArea = 0
  for (const s of closed) {
    const poly = dedupe(s.points.map(([x, y]) => [x, -y] as Vec2), 1e-9 * 1)
    if (poly.length < 3) continue
    const area = Math.abs(signedArea(poly))
    if (area > bestArea) {
      best = poly
      bestArea = area
    }
  }
  if (!best || !(bestArea > 0)) return { ok: false, error: 'tooFewPoints' }
  return { ok: true, polygon: centerPolygon(ensureCCW(best)) }
}

/**
 * Convenience: import and scale to `widthMm`, with the flattening tolerance given in mm.
 * Runs a coarse pass to learn the scale, then flattens again with tolerance toleranceMm / scale.
 */
export function importSvgToWidth(svgText: string, widthMm: number, toleranceMm = 0.05): SvgImportResult {
  // Pass 1 learns the size of the drawing; the tolerance is tried from coarse to fine so tiny viewBoxes work too.
  let width = 0
  let failure: SvgImportResult = { ok: false, error: 'tooFewPoints' }
  for (const tolerance of [1, 0.01, 0.0001]) {
    const r = parseSvgOutline(svgText, { tolerance })
    if (!r.ok) {
      failure = r
      if (r.error !== 'tooFewPoints') return r
      continue
    }
    const xs = r.polygon.map((p) => p[0])
    width = Math.max(...xs) - Math.min(...xs)
    if (width > 0) break
  }
  if (!(width > 0)) return failure
  const scale = widthMm / width
  const fine = parseSvgOutline(svgText, { tolerance: toleranceMm / scale })
  if (!fine.ok) return fine
  return { ok: true, polygon: fine.polygon.map(([x, y]) => [x * scale, y * scale] as Vec2) }
}
