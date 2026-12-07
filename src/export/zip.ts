import JSZip from 'jszip'

export interface ZipEntry {
  name: string
  data: ArrayBuffer | Uint8Array | string
}

/** Pack several files into one zip. */
export async function zipFiles(files: ZipEntry[]): Promise<Blob> {
  const zip = new JSZip()
  for (const f of files) zip.file(f.name, f.data)
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
}
