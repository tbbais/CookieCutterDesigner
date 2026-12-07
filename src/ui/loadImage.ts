import type { RgbaImage } from '../shapes/imageTrace'

/** Longest side (px) of the image kept in memory for tracing. The tracer itself works at <= 512 px. */
export const LOAD_MAX_SIDE = 1024

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file)
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() }
    } catch {
      // Fall through to the Image element.
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('decode'))
      img.src = url
    })
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => undefined }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Decode an image file to RGBA pixels, downscaled so the longest side is at most `maxSide`. Throws on failure. */
export async function loadImageData(file: Blob, maxSide = LOAD_MAX_SIDE): Promise<RgbaImage> {
  const d = await decode(file)
  try {
    if (d.width < 1 || d.height < 1) throw new Error('empty')
    const f = Math.min(1, maxSide / Math.max(d.width, d.height))
    const w = Math.max(1, Math.round(d.width * f))
    const h = Math.max(1, Math.round(d.height * f))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('canvas')
    ctx.drawImage(d.source, 0, 0, w, h)
    return ctx.getImageData(0, 0, w, h)
  } finally {
    d.close()
  }
}

/** True when any pixel is noticeably transparent (so "use transparency" makes sense). */
export function hasTransparency(img: RgbaImage): boolean {
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i]! < 250) return true
  return false
}
