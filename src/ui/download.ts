import { batchFileName } from '../export/batch'

/** `<shape-name>_<width>mm.stl`, the same naming as the batch zip. */
export const stlFileName = batchFileName

export function downloadBlob(data: BlobPart, fileName: string, type = 'application/octet-stream'): void {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
