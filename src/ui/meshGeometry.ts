import type { Mesh } from '../geometry/types'

export interface MeshBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
  maxZ: number
}

export function meshBounds(mesh: Mesh): MeshBounds {
  const p = mesh.positions
  const b: MeshBounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, maxZ: 0 }
  for (let i = 0; i < p.length; i += 3) {
    b.minX = Math.min(b.minX, p[i]!)
    b.maxX = Math.max(b.maxX, p[i]!)
    b.minY = Math.min(b.minY, p[i + 1]!)
    b.maxY = Math.max(b.maxY, p[i + 1]!)
    b.maxZ = Math.max(b.maxZ, p[i + 2]!)
  }
  return b
}
