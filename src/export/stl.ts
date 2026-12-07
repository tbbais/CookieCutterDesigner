import type { Mesh } from '../geometry/types'

/** Encode a mesh as binary STL (80 byte header, uint32 count, 50 bytes per triangle). */
export function meshToBinarySTL(mesh: Mesh): ArrayBuffer {
  const { positions: p, indices } = mesh
  const triCount = indices.length / 3
  const buffer = new ArrayBuffer(84 + triCount * 50)
  const view = new DataView(buffer)
  new TextEncoder().encodeInto('Cookie Cutter Designer binary STL', new Uint8Array(buffer, 0, 80))
  view.setUint32(80, triCount, true)

  let offset = 84
  for (let t = 0; t < triCount; t++) {
    const a = indices[t * 3]! * 3
    const b = indices[t * 3 + 1]! * 3
    const c = indices[t * 3 + 2]! * 3
    const ux = p[b]! - p[a]!
    const uy = p[b + 1]! - p[a + 1]!
    const uz = p[b + 2]! - p[a + 2]!
    const vx = p[c]! - p[a]!
    const vy = p[c + 1]! - p[a + 1]!
    const vz = p[c + 2]! - p[a + 2]!
    let nx = uy * vz - uz * vy
    let ny = uz * vx - ux * vz
    let nz = ux * vy - uy * vx
    const len = Math.hypot(nx, ny, nz) || 1
    nx /= len
    ny /= len
    nz /= len
    for (const v of [nx, ny, nz, p[a]!, p[a + 1]!, p[a + 2]!, p[b]!, p[b + 1]!, p[b + 2]!, p[c]!, p[c + 1]!, p[c + 2]!]) {
      view.setFloat32(offset, v, true)
      offset += 4
    }
    view.setUint16(offset, 0, true)
    offset += 2
  }
  return buffer
}
