import { getPreset, SHAPE_PRESETS, type ShapePreset } from './presets'
import type { CustomShape } from './customShape'

/** The preset or custom shape with this id; falls back to the first preset. */
export function findSource(shapeId: string, customShapes: readonly CustomShape[]): ShapePreset | CustomShape {
  return customShapes.find((s) => s.id === shapeId) ?? SHAPE_PRESETS.find((p) => p.id === shapeId) ?? getPreset(SHAPE_PRESETS[0]!.id)
}

export function isCustomShape(source: ShapePreset | CustomShape): source is CustomShape {
  return 'points' in source
}

export function newShapeId(): string {
  const c = globalThis.crypto
  return typeof c?.randomUUID === 'function' ? c.randomUUID() : `shape-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** A simple mirrored starting shape (an egg), 34 x 40 mm. */
export function createBlobShape(id: string, name: string): CustomShape {
  return {
    id,
    name,
    mirror: true,
    cornerRadius: 0,
    source: 'drawn',
    points: [
      [0, 20],
      [9, 18],
      [15.5, 10],
      [17, 0],
      [14.5, -10],
      [8, -17],
      [0, -20],
    ],
  }
}
