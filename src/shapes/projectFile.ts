import type { DetailLine, Vec2 } from '../geometry/types'
import type { Lang } from '../i18n/dictionaries'
import { parseSettings, type Settings } from '../ui/settings'
import { MAX_DETAIL_LINES, MAX_DETAIL_POINTS, clampCornerRadius, minPoints, type CustomShape, type CustomShapeSource } from './customShape'

export const PROJECT_FORMAT = 'cookie-cutter-designer'
export const PROJECT_VERSION = 1
export const CUSTOM_SHAPES_KEY = 'cookie-cutter-designer:custom-shapes:v1'

export const MAX_CUSTOM_SHAPES = 50
export const MAX_POINTS = 1000
const MAX_COORD = 10000

export interface Project {
  settings: Settings
  customShapes: CustomShape[]
}

export type ProjectErrorCode =
  | 'invalidJson'
  | 'notAProject'
  | 'unsupportedVersion'
  | 'invalidSettings'
  | 'invalidShape'
  | 'tooManyShapes'

export type ProjectResult =
  | { ok: true; project: Project }
  | { ok: false; error: ProjectErrorCode; /** Index of the offending custom shape, for invalidShape. */ index?: number }

type Rec = Record<string, unknown>
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const SOURCES: CustomShapeSource[] = ['drawn', 'svg', 'preset-copy', 'photo']

/** Validate one custom shape from untrusted data; null if it is unusable. Radius is clamped, name trimmed. */
export function parseCustomShape(raw: unknown): CustomShape | null {
  if (!isRec(raw)) return null
  if (typeof raw.id !== 'string' || raw.id.length === 0 || raw.id.length > 80) return null
  if (!Array.isArray(raw.points) || raw.points.length > MAX_POINTS) return null
  const mirror = raw.mirror === true
  const points: Vec2[] = []
  for (const p of raw.points) {
    if (!Array.isArray(p) || p.length !== 2) return null
    const [x, y] = p as unknown[]
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null
    if (Math.abs(x) > MAX_COORD || Math.abs(y) > MAX_COORD) return null
    points.push([mirror ? Math.max(0, x) : x, y])
  }
  if (points.length < minPoints(mirror)) return null
  const details = parseDetails(raw.details)
  if (details === null) return null
  return {
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name.slice(0, 60) : raw.id,
    points,
    mirror,
    cornerRadius: clampCornerRadius(typeof raw.cornerRadius === 'number' ? raw.cornerRadius : 0),
    source: SOURCES.find((s) => s === raw.source) ?? 'drawn',
    ...(details.length > 0 ? { details } : {}),
  }
}

/** Optional detail lines: undefined gives []; malformed data, too many lines or too many points gives null. */
export function parseDetails(raw: unknown): DetailLine[] | null {
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > MAX_DETAIL_LINES) return null
  const lines: DetailLine[] = []
  for (const l of raw) {
    if (!Array.isArray(l) || l.length < 2 || l.length > MAX_DETAIL_POINTS) return null
    const line: Vec2[] = []
    for (const p of l) {
      if (!Array.isArray(p) || p.length !== 2) return null
      const [x, y] = p as unknown[]
      if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null
      if (Math.abs(x) > MAX_COORD || Math.abs(y) > MAX_COORD) return null
      line.push([x, y])
    }
    lines.push(line)
  }
  return lines
}

/** Serialize settings and custom shapes as pretty JSON for export. */
export function serializeProject(settings: Settings, customShapes: readonly CustomShape[]): string {
  return JSON.stringify({ format: PROJECT_FORMAT, version: PROJECT_VERSION, settings, customShapes }, null, 2)
}

/**
 * Validate an imported project (JSON text or already parsed). Settings are sanitized by parseSettings
 * (bad fields fall back to defaults); custom shapes are validated strictly, one bad shape rejects the file.
 */
export function parseProject(input: unknown, lang: Lang): ProjectResult {
  let raw = input
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input)
    } catch {
      return { ok: false, error: 'invalidJson' }
    }
  }
  if (!isRec(raw) || raw.format !== PROJECT_FORMAT) return { ok: false, error: 'notAProject' }
  if (raw.version !== PROJECT_VERSION) return { ok: false, error: 'unsupportedVersion' }
  if (!isRec(raw.settings)) return { ok: false, error: 'invalidSettings' }
  const rawShapes = raw.customShapes === undefined ? [] : raw.customShapes
  if (!Array.isArray(rawShapes)) return { ok: false, error: 'invalidShape' }
  if (rawShapes.length > MAX_CUSTOM_SHAPES) return { ok: false, error: 'tooManyShapes' }
  const customShapes: CustomShape[] = []
  const ids = new Set<string>()
  for (let i = 0; i < rawShapes.length; i++) {
    const shape = parseCustomShape(rawShapes[i])
    if (!shape || ids.has(shape.id)) return { ok: false, error: 'invalidShape', index: i }
    ids.add(shape.id)
    customShapes.push(shape)
  }
  return { ok: true, project: { settings: parseSettings(raw.settings, lang, [...ids]), customShapes } }
}

type ReadStorage = Pick<Storage, 'getItem'>
type WriteStorage = Pick<Storage, 'setItem'>

/** Custom shapes from localStorage; invalid entries are dropped, any failure gives []. */
export function loadCustomShapes(storage: ReadStorage | undefined): CustomShape[] {
  try {
    const raw = storage?.getItem(CUSTOM_SHAPES_KEY)
    if (!raw) return []
    const data: unknown = JSON.parse(raw)
    if (!isRec(data) || data.version !== PROJECT_VERSION || !Array.isArray(data.shapes)) return []
    const seen = new Set<string>()
    const out: CustomShape[] = []
    for (const s of data.shapes.slice(0, MAX_CUSTOM_SHAPES)) {
      const shape = parseCustomShape(s)
      if (shape && !seen.has(shape.id)) {
        seen.add(shape.id)
        out.push(shape)
      }
    }
    return out
  } catch {
    return []
  }
}

export function saveCustomShapes(storage: WriteStorage | undefined, shapes: readonly CustomShape[]): void {
  try {
    storage?.setItem(CUSTOM_SHAPES_KEY, JSON.stringify({ version: PROJECT_VERSION, shapes }))
  } catch {
    // Storage full or blocked: shapes just won't persist.
  }
}
