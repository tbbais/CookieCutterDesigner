import JSZip from 'jszip'
import type { Mesh } from '../geometry/types'

export interface ThreeMfObject {
  name: string
  mesh: Mesh
  /**
   * Optional translation [x, y, z] in mm applied through the build item transform (mesh vertices are not
   * changed). Used verbatim when given, and the object is then skipped by auto-arrangement.
   */
  offset?: readonly [number, number, number]
}

export interface ThreeMfOptions {
  unit?: 'millimeter'
  /**
   * 'x' (default): objects without `offset` are placed side by side along X, in list order, with `gap`
   * between their bounding boxes; each is moved so its bounding box starts at x = cursor and y = 0 (z unchanged).
   * 'none': no translation unless an object has `offset`.
   */
  arrange?: 'x' | 'none'
  /** Gap between objects in mm for arrange 'x'. Default 10. */
  gap?: number
}

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>' +
  '</Types>'

const RELS =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>' +
  '</Relationships>'

export function escapeXml(s: string): string {
  // Also drop characters that are illegal in XML 1.0.
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/[&<>"']/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&apos;',
  )
}

/** Compact number: up to 4 decimals, no trailing zeros, no "-0". */
export function fmt(n: number): string {
  const r = Math.round(n * 1e4) / 1e4
  return Object.is(r, -0) || r === 0 ? '0' : String(r)
}

interface Welded {
  verts: number[]
  tris: number[]
  min: [number, number, number]
  max: [number, number, number]
}

/** Weld vertices that print to the same 4-decimal coordinates and drop degenerate triangles. */
function weld(mesh: Mesh): Welded {
  const map = new Map<string, number>()
  const remap: number[] = []
  const verts: number[] = []
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  const count = Math.floor(mesh.positions.length / 3)
  for (let i = 0; i < count; i++) {
    const c = [0, 1, 2].map((k) => Math.round(mesh.positions[i * 3 + k]! * 1e4) / 1e4)
    const key = c.map((v) => (v === 0 ? 0 : v)).join(',')
    let idx = map.get(key)
    if (idx === undefined) {
      idx = verts.length / 3
      map.set(key, idx)
      verts.push(c[0]!, c[1]!, c[2]!)
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k]!, c[k]!)
        max[k] = Math.max(max[k]!, c[k]!)
      }
    }
    remap.push(idx)
  }
  const tris: number[] = []
  for (let t = 0; t + 2 < mesh.indices.length; t += 3) {
    const a = remap[mesh.indices[t]!]!
    const b = remap[mesh.indices[t + 1]!]!
    const c = remap[mesh.indices[t + 2]!]!
    if (a !== b && b !== c && a !== c) tris.push(a, b, c)
  }
  if (verts.length === 0) {
    min.fill(0)
    max.fill(0)
  }
  return { verts, tris, min, max }
}

/** Build the 3D/3dmodel.model XML text. */
export function buildModelXml(objects: readonly ThreeMfObject[], options: ThreeMfOptions = {}): string {
  const unit = options.unit ?? 'millimeter'
  const arrange = options.arrange ?? 'x'
  const gap = options.gap ?? 10
  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>\n',
    `<model unit="${unit}" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">`,
    '<metadata name="Application">Cookie Cutter Designer</metadata>',
    '<resources>',
  ]
  const items: string[] = []
  let cursor = 0
  objects.forEach((obj, i) => {
    const id = i + 1
    const w = weld(obj.mesh)
    out.push(`<object id="${id}" name="${escapeXml(obj.name)}" type="model"><mesh><vertices>`)
    for (let v = 0; v < w.verts.length; v += 3) {
      out.push(`<vertex x="${fmt(w.verts[v]!)}" y="${fmt(w.verts[v + 1]!)}" z="${fmt(w.verts[v + 2]!)}"/>`)
    }
    out.push('</vertices><triangles>')
    for (let t = 0; t < w.tris.length; t += 3) {
      out.push(`<triangle v1="${w.tris[t]}" v2="${w.tris[t + 1]}" v3="${w.tris[t + 2]}"/>`)
    }
    out.push('</triangles></mesh></object>')

    let off: readonly [number, number, number] | null = obj.offset ?? null
    if (!off && arrange === 'x') {
      off = [cursor - w.min[0], -w.min[1], 0]
      cursor += w.max[0] - w.min[0] + gap
    }
    const tr = off ? ` transform="1 0 0 0 1 0 0 0 1 ${fmt(off[0])} ${fmt(off[1])} ${fmt(off[2])}"` : ''
    items.push(`<item objectid="${id}"${tr}/>`)
  })
  out.push('</resources><build>', ...items, '</build></model>')
  return out.join('\n')
}

/** A valid 3MF Core package as bytes (zip). */
export async function meshesTo3MFBytes(objects: readonly ThreeMfObject[], options: ThreeMfOptions = {}): Promise<Uint8Array> {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', CONTENT_TYPES)
  zip.file('_rels/.rels', RELS)
  zip.file('3D/3dmodel.model', buildModelXml(objects, options))
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

/** Same package as a Blob (browser download). */
export async function meshesTo3MF(objects: readonly ThreeMfObject[], options: ThreeMfOptions = {}): Promise<Blob> {
  const bytes = await meshesTo3MFBytes(objects, options)
  return new Blob([bytes as BlobPart], { type: 'model/3mf' })
}
