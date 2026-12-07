import { roundCorners } from '../geometry/offset'
import { normalizeOutline } from '../geometry/outline'
import type { Polygon, Vec2 } from '../geometry/types'

export interface ShapePreset {
  /** Stable English id, usable in file names. */
  id: string
  /** Width in mm the preset is designed for. */
  defaultWidth: number
  /** Outline in mm, CCW, centered at the origin, `defaultWidth` wide. Scale with scaleToWidth for other sizes. */
  create(): Polygon
}

/** Right half of the cat head, from the notch between the ears, clockwise (plan.md "Kattenkop-preset"). */
const CAT_UPPER: Vec2[] = [
  [0, 9.4],
  [7.5, 11.2],
  [12.3, 18.0],
  [15.2, 9.6],
  [17.3, 4.5],
  [17.5, 1.0],
]
const CAT_CHEEK_STEPS = 28
/** Corner rounding radius (mm) in the cat's natural size: buffer(0.25).buffer(-0.5).buffer(0.25). */
const CAT_ROUND_RADIUS = 0.25

function catHead(): Polygon {
  const right: Vec2[] = [...CAT_UPPER]
  for (let i = 1; i <= CAT_CHEEK_STEPS; i++) {
    const a = ((Math.PI / 2) * i) / CAT_CHEEK_STEPS
    right.push([17.5 * Math.cos(a) ** (2 / 2.7), 1.0 - 16.0 * Math.sin(a) ** (2 / 2.7)])
  }
  // Mirror around the y-axis; skip the points on the axis so they are not duplicated.
  const left = right
    .slice(1, -1)
    .reverse()
    .map(([x, y]) => [-x, y] as Vec2)
  const outline = [...right, ...left]
  return normalizeOutline(roundCorners(outline, CAT_ROUND_RADIUS), { width: 35 })
}

function circle(): Polygon {
  const n = 120
  return normalizeOutline(
    Array.from({ length: n }, (_, i) => [Math.cos((2 * Math.PI * i) / n), Math.sin((2 * Math.PI * i) / n)] as Vec2),
    { width: 40 },
  )
}

function oval(): Polygon {
  const n = 120
  return normalizeOutline(
    Array.from({ length: n }, (_, i) => [1.4 * Math.cos((2 * Math.PI * i) / n), Math.sin((2 * Math.PI * i) / n)] as Vec2),
    { width: 50 },
  )
}

function heart(): Polygon {
  const n = 120
  return normalizeOutline(
    Array.from({ length: n }, (_, i) => {
      const t = (2 * Math.PI * i) / n
      return [
        16 * Math.sin(t) ** 3,
        13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t),
      ] as Vec2
    }),
    { width: 40 },
  )
}

function star(): Polygon {
  const points = 5
  const innerRatio = 0.45
  const pts: Vec2[] = []
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? 1 : innerRatio
    const a = Math.PI / 2 + (Math.PI * i) / points
    pts.push([r * Math.cos(a), r * Math.sin(a)])
  }
  return normalizeOutline(pts, { width: 45 })
}

export const SHAPE_PRESETS: ShapePreset[] = [
  { id: 'cat', defaultWidth: 35, create: catHead },
  { id: 'circle', defaultWidth: 40, create: circle },
  { id: 'heart', defaultWidth: 40, create: heart },
  { id: 'star', defaultWidth: 45, create: star },
  { id: 'oval', defaultWidth: 50, create: oval },
]

export function getPreset(id: string): ShapePreset {
  const preset = SHAPE_PRESETS.find((p) => p.id === id)
  if (!preset) throw new Error(`Unknown shape preset: ${id}`)
  return preset
}
