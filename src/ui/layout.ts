import type { MeshBounds } from './meshGeometry'

export const PART_GAP = 10

export interface PartLayout {
  /** Translation [x, y] in mm for each part, in input order. */
  offsets: [number, number][]
  /** Bounds of everything after the translation, centered on the bed origin. */
  total: MeshBounds
}

/**
 * Place parts side by side along X with `gap` between their bounding boxes (each part keeps its own y
 * center), then center the whole footprint on the origin so it sits in the middle of the bed grid.
 */
export function layoutParts(bounds: readonly MeshBounds[], gap = PART_GAP): PartLayout {
  const total: MeshBounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, maxZ: 0 }
  const offsets: [number, number][] = []
  let cursor = 0
  for (const b of bounds) {
    const dx = cursor - b.minX
    offsets.push([dx, 0])
    total.minX = Math.min(total.minX, b.minX + dx)
    total.maxX = Math.max(total.maxX, b.maxX + dx)
    total.minY = Math.min(total.minY, b.minY)
    total.maxY = Math.max(total.maxY, b.maxY)
    total.maxZ = Math.max(total.maxZ, b.maxZ)
    cursor = b.maxX + dx + gap
  }
  if (bounds.length === 0) return { offsets, total: { minX: 0, maxX: 0, minY: 0, maxY: 0, maxZ: 0 } }
  const cx = (total.minX + total.maxX) / 2
  const cy = (total.minY + total.maxY) / 2
  return {
    offsets: offsets.map(([x, y]) => [x - cx, y - cy]),
    total: { minX: total.minX - cx, maxX: total.maxX - cx, minY: total.minY - cy, maxY: total.maxY - cy, maxZ: total.maxZ },
  }
}
