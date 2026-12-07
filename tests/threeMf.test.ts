import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { buildModelXml, escapeXml, fmt, meshesTo3MF, meshesTo3MFBytes } from '../src/export/threeMf'
import type { Mesh } from '../src/geometry/types'

/** Unit cube with duplicated vertices per face-ish (24 verts, 12 tris) when `dup`, else 8 verts. */
function cube(size: number, x0 = 0, dup = false): Mesh {
  const c: number[][] = []
  for (const z of [0, size]) for (const y of [0, size]) for (const x of [0, size]) c.push([x + x0, y, z])
  const positions = c.flat()
  const indices = [0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5]
  if (!dup) return { positions, indices }
  // unwelded: every triangle has its own vertices
  const p2: number[] = []
  const i2: number[] = []
  indices.forEach((ix, n) => {
    p2.push(positions[ix * 3]!, positions[ix * 3 + 1]!, positions[ix * 3 + 2]!)
    i2.push(n)
  })
  return { positions: p2, indices: i2 }
}

const count = (s: string, re: RegExp) => (s.match(re) ?? []).length

async function unzip(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes)
  return { zip, model: await zip.file('3D/3dmodel.model')!.async('string') }
}

describe('3MF export', () => {
  it('contains the three required files with correct content types', async () => {
    const { zip, model } = await unzip(await meshesTo3MFBytes([{ name: 'cutter', mesh: cube(10) }]))
    expect(Object.keys(zip.files).sort()).toEqual(expect.arrayContaining(['[Content_Types].xml', '_rels/.rels', '3D/3dmodel.model']))
    const types = await zip.file('[Content_Types].xml')!.async('string')
    expect(types).toContain('Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"')
    expect(types).toContain('Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"')
    const rels = await zip.file('_rels/.rels')!.async('string')
    expect(rels).toContain('Target="/3D/3dmodel.model"')
    expect(model).toContain('<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">')
    expect(count(model, /<object /g)).toBe(1)
    expect(model).toContain('type="model"')
  })

  it('matches vertex and triangle counts and welds duplicate vertices', async () => {
    const { model } = await unzip(await meshesTo3MFBytes([{ name: 'a', mesh: cube(10) }, { name: 'b', mesh: cube(5, 0, true) }]))
    expect(count(model, /<vertex /g)).toBe(16) // 8 + 8 after welding the 36 duplicates
    expect(count(model, /<triangle /g)).toBe(24)
    const maxIndex = Math.max(...[...model.matchAll(/v[123]="(\d+)"/g)].map((m) => Number(m[1])))
    expect(maxIndex).toBe(7)
  })

  it('two objects give two build items placed side by side without overlap', () => {
    const xml = buildModelXml([
      { name: 'cutter', mesh: cube(30) },
      { name: 'pusher', mesh: cube(20, 100) },
    ])
    expect(count(xml, /<item /g)).toBe(2)
    const tx = [...xml.matchAll(/<item objectid="\d+" transform="1 0 0 0 1 0 0 0 1 (\S+) (\S+) (\S+)"/g)].map((m) => Number(m[1]))
    expect(tx).toHaveLength(2)
    // object 1 spans [tx0, tx0+30]; object 2 starts at 100 + tx1 which must be >= end of 1 + gap
    const start2 = 100 + tx[1]!
    const end1 = 0 + tx[0]! + 30
    expect(tx[0]).toBe(0)
    expect(start2 - end1).toBeCloseTo(10, 6)
  })

  it('supports a custom gap, explicit offsets and no arrangement', () => {
    const gap = buildModelXml([{ name: 'a', mesh: cube(10) }, { name: 'b', mesh: cube(10) }], { gap: 3 })
    expect(gap).toContain('transform="1 0 0 0 1 0 0 0 1 13 0 0"')
    const none = buildModelXml([{ name: 'a', mesh: cube(10) }], { arrange: 'none' })
    expect(none).toContain('<item objectid="1"/>')
    const off = buildModelXml([{ name: 'a', mesh: cube(10), offset: [5, 6, 7] }])
    expect(off).toContain('transform="1 0 0 0 1 0 0 0 1 5 6 7"')
  })

  it('escapes object names and formats numbers compactly', () => {
    expect(escapeXml(`<a & "b" 'c'>`)).toBe('&lt;a &amp; &quot;b&quot; &apos;c&apos;&gt;')
    const xml = buildModelXml([{ name: 'Tom & <Jerry> "x"', mesh: cube(1) }])
    expect(xml).toContain('name="Tom &amp; &lt;Jerry&gt; &quot;x&quot;"')
    expect(xml).not.toContain('<Jerry>')
    expect(fmt(1.23456789)).toBe('1.2346')
    expect(fmt(2)).toBe('2')
    expect(fmt(-0.00001)).toBe('0')
  })

  it('produces a Blob', async () => {
    const blob = await meshesTo3MF([{ name: 'a', mesh: cube(2) }])
    expect(blob.size).toBeGreaterThan(100)
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    expect(zip.file('3D/3dmodel.model')).not.toBeNull()
  })
})
