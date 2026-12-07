import { BufferGeometry, Float32BufferAttribute } from 'three'
import type { Mesh } from '../geometry/types'

/** Thin adapter from the plain-array Mesh to a three.js geometry. Caller disposes it. */
export function meshToGeometry(mesh: Mesh): BufferGeometry {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(Float32Array.from(mesh.positions), 3))
  geometry.setIndex(Array.from(mesh.indices))
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  return geometry
}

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
