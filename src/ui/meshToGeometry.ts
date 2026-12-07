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
