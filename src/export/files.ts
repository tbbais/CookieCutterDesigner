import type { Mesh } from '../geometry/types'
import { formatWidth, slugifyName } from './batch'
import { meshToBinarySTL } from './stl'
import type { ZipEntry } from './zip'

// jszip and the 3MF writer are loaded at export time so they stay out of the initial bundle.
const zipFiles = async (files: ZipEntry[]) => (await import('./zip')).zipFiles(files)

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

export type ExportFormat = 'stl' | '3mf'
export type ExportPartKind = 'cutter' | 'pusher' | 'stamp'

export interface ExportPart {
  kind: ExportPartKind
  mesh: Mesh
}

/** `<name>_<width>mm[_<suffix>].<ext>`. */
export function exportFileName(name: string, width: number, ext: string, suffix?: string): string {
  return `${slugifyName(name)}_${formatWidth(width)}mm${suffix ? `_${suffix}` : ''}.${ext}`
}

/**
 * The files for one size. STL: one file per part. The name gets a part suffix when there are several
 * parts or for a stamp (`_cutter`, `_pusher`, `_stamp`); a lone cutter keeps the plain
 * `<name>_<w>mm.stl`. 3MF: always one file with all parts, auto-arranged side by side.
 */
export async function exportFiles(parts: readonly ExportPart[], name: string, width: number, format: ExportFormat): Promise<ZipEntry[]> {
  const lone = parts.length === 1 ? parts[0]! : null
  if (format === '3mf') {
    const { meshesTo3MFBytes } = await import('./threeMf')
    const bytes = await meshesTo3MFBytes(parts.map((p) => ({ name: p.kind, mesh: p.mesh })))
    return [{ name: exportFileName(name, width, '3mf', lone && lone.kind !== 'cutter' ? lone.kind : undefined), data: bytes }]
  }
  return parts.map((p) => ({
    name: exportFileName(name, width, 'stl', lone && p.kind === 'cutter' ? undefined : p.kind),
    data: meshToBinarySTL(p.mesh),
  }))
}

export interface ExportFile {
  blob: Blob
  fileName: string
  mime: string
}

/** One download for one size: the single file, or a zip when there are several files. */
export async function exportDownload(parts: readonly ExportPart[], name: string, width: number, format: ExportFormat): Promise<ExportFile> {
  const files = await exportFiles(parts, name, width, format)
  if (files.length === 1) {
    const f = files[0]!
    const mime = format === '3mf' ? 'model/3mf' : 'model/stl'
    return { blob: new Blob([f.data as BlobPart], { type: mime }), fileName: f.name, mime }
  }
  return { blob: await zipFiles(files), fileName: exportFileName(name, width, 'zip'), mime: 'application/zip' }
}

export interface BatchExportOptions {
  format: ExportFormat
  /** Called after each size: (done, total). */
  onProgress?: (done: number, total: number) => void
}

/**
 * Zip with the files of every size (see exportFiles): STL per part or one 3MF per size. `build` returns
 * the parts for an inner width (cutter, cutter + pusher or stamp). Needs `await initGeometry()`.
 */
export async function buildBatchExportZip(
  sizes: number[],
  name: string,
  build: (width: number) => ExportPart[],
  options: BatchExportOptions,
): Promise<Blob> {
  const files: ZipEntry[] = []
  for (let i = 0; i < sizes.length; i++) {
    const width = sizes[i]!
    files.push(...(await exportFiles(build(width), name, width, options.format)))
    options.onProgress?.(i + 1, sizes.length)
    await tick()
  }
  return zipFiles(files)
}
