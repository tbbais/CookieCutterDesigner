import { buildCutter } from '../geometry/cutter'
import { scaleToWidth } from '../geometry/outline'
import type { CutterParams, OffsetOptions, Polygon } from '../geometry/types'
import { DEFAULT_OFFSET_OPTIONS } from '../config/defaults'
import { meshToBinarySTL } from './stl'
import { zipFiles } from './zip'

/** Allowed inner widths (mm) for batch sizes; same range as the single-size control. */
export const BATCH_SIZE_LIMITS = { min: 10, max: 150 }
export const BATCH_MAX_SIZES = 30

export type SizeIssueReason = 'notANumber' | 'outOfRange' | 'tooMany'

export interface SizeListResult {
  /** Sorted, unique, positive, within limits, rounded to 0.01 mm. */
  sizes: number[]
  /** Entries that were rejected, with the reason. */
  invalid: { text: string; reason: SizeIssueReason }[]
}

/**
 * Parse "25, 30, 35 45;55" into sizes. Separators: comma, semicolon, whitespace. A trailing "mm" is
 * allowed. Decimals use a point ("32.5").
 */
export function parseSizeList(text: string, limits = BATCH_SIZE_LIMITS, maxCount = BATCH_MAX_SIZES): SizeListResult {
  const invalid: SizeListResult['invalid'] = []
  const found = new Set<number>()
  for (const entry of text.split(/[\s,;]+/).filter(Boolean)) {
    const cleaned = entry.replace(/mm$/i, '')
    if (!/^\d*\.?\d+$|^\d+\.$/.test(cleaned)) {
      invalid.push({ text: entry, reason: 'notANumber' })
      continue
    }
    const v = Math.round(Number(cleaned) * 100) / 100
    if (!(v >= limits.min && v <= limits.max)) {
      invalid.push({ text: entry, reason: 'outOfRange' })
      continue
    }
    found.add(v)
  }
  const sorted = [...found].sort((a, b) => a - b)
  for (const extra of sorted.slice(maxCount)) invalid.push({ text: String(extra), reason: 'tooMany' })
  return { sizes: sorted.slice(0, maxCount), invalid }
}

/** Lowercase ASCII slug for file names; falls back to "cutter". */
export function slugifyName(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return slug || 'cutter'
}

/** 25 -> "25", 32.5 -> "32.5", 32.50 -> "32.5". */
export function formatWidth(width: number): string {
  return String(Number(width.toFixed(2)))
}

export const batchFileName = (name: string, width: number): string => `${slugifyName(name)}_${formatWidth(width)}mm.stl`

/** Inner outline for a given inner width in mm (for example via resolveOutline), or one polygon scaled uniformly. */
export type BatchOutline = Polygon | ((width: number) => Polygon)

export interface BatchOptions {
  offset?: OffsetOptions
  /** Called after each size: (done, total). */
  onProgress?: (done: number, total: number) => void
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/**
 * One binary STL per size in a zip, named `<name>_<width>mm.stl`. `sizes` are inner outline widths.
 * Only the outline is scaled; the wall, flange and taper in `params` stay the same for every size.
 * Needs `await initGeometry()`. Throws if a size cannot be built.
 */
export async function buildBatchZip(
  outline: BatchOutline,
  sizes: number[],
  params: CutterParams,
  name: string,
  options: BatchOptions = {},
): Promise<Blob> {
  const files: { name: string; data: ArrayBuffer }[] = []
  for (let i = 0; i < sizes.length; i++) {
    const width = sizes[i]!
    const inner = typeof outline === 'function' ? outline(width) : scaleToWidth(outline, width)
    const mesh = buildCutter(inner, params, options.offset ?? DEFAULT_OFFSET_OPTIONS)
    files.push({ name: batchFileName(name, width), data: meshToBinarySTL(mesh) })
    options.onProgress?.(i + 1, sizes.length)
    await tick()
  }
  return zipFiles(files)
}
