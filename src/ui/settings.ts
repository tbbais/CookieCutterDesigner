import {
  DEFAULT_CUTTER_PARAMS,
  DEFAULT_OFFSET_OPTIONS,
  DEFAULT_WARNING_THRESHOLDS,
  type WarningThresholds,
} from '../config/defaults'
import {
  DEFAULT_MATERIAL_ID,
  DEFAULT_PRINTER_ID,
  PRINTER_PROFILES,
  getPrinter,
  type PrinterProfile,
} from '../config/printers'
import { detectLanguage, isLang, type Lang } from '../i18n/dictionaries'
import { SHAPE_PRESETS } from '../shapes/presets'
import type { CutterParams, OffsetOptions } from '../geometry/types'

export const SETTINGS_KEY = 'cookie-cutter-designer:settings:v1'
export const CUSTOM_ID = 'custom'
export const MATERIAL_IDS = ['pla', 'petg', 'tpu', CUSTOM_ID] as const

export type SizeMode = 'width' | 'height'

export interface Settings {
  shapeId: string
  sizeMode: SizeMode
  /** Width or height in mm of the inner outline, depending on sizeMode. */
  size: number
  /** Corner rounding in mm applied to presets (custom shapes carry their own radius); 0 = as designed. */
  cornerRadius: number
  params: CutterParams
  /** A built-in profile id, a saved profile id or CUSTOM_ID. */
  printerId: string
  customPrinter: PrinterProfile
  savedPrinters: PrinterProfile[]
  materialId: string
  customMaterialName: string
  thresholds: WarningThresholds
  offset: OffsetOptions
  lang: Lang
}

export interface Limits {
  min: number
  max: number
  step: number
}

export const PARAM_LIMITS = {
  size: { min: 10, max: 150, step: 0.5 },
  cornerRadius: { min: 0, max: 2, step: 0.1 },
  wall: { min: 0.4, max: 4, step: 0.05 },
  edge: { min: 0.2, max: 4, step: 0.05 },
  height: { min: 4, max: 40, step: 0.5 },
  flangeThickness: { min: 0, max: 6, step: 0.1 },
  flangeWidth: { min: 0, max: 15, step: 0.5 },
  taper: { min: 0, max: 10, step: 0.5 },
  clearance: { min: 0, max: 1, step: 0.05 },
} satisfies Record<string, Limits>

export const PRINTER_LIMITS = {
  nozzleDiameter: { min: 0.1, max: 2, step: 0.05 },
  lineWidth: { min: 0.1, max: 2.5, step: 0.05 },
  bed: { min: 20, max: 1000, step: 1 },
} satisfies Record<string, Limits>

export const ADVANCED_LIMITS = {
  minWallLines: { min: 1, max: 6, step: 1 },
  minFeatureWidth: { min: 0.2, max: 3, step: 0.1 },
  maxHeight: { min: 5, max: 100, step: 1 },
  taperSlices: { min: 1, max: 20, step: 1 },
  miterLimit: { min: 1, max: 20, step: 0.5 },
  arcTolerance: { min: 0.005, max: 0.2, step: 0.005 },
  cleanDistance: { min: 0, max: 0.1, step: 0.005 },
} satisfies Record<string, Limits>

export const CUSTOM_PRINTER_BASE: PrinterProfile = { ...getPrinter(DEFAULT_PRINTER_ID), id: CUSTOM_ID, name: 'Custom' }

export function defaultSettings(lang: Lang): Settings {
  const shape = SHAPE_PRESETS[0]!
  return {
    shapeId: shape.id,
    sizeMode: 'width',
    size: shape.defaultWidth,
    cornerRadius: 0,
    params: { ...DEFAULT_CUTTER_PARAMS },
    printerId: DEFAULT_PRINTER_ID,
    customPrinter: { ...CUSTOM_PRINTER_BASE },
    savedPrinters: [],
    materialId: DEFAULT_MATERIAL_ID,
    customMaterialName: '',
    thresholds: { ...DEFAULT_WARNING_THRESHOLDS },
    offset: { ...DEFAULT_OFFSET_OPTIONS },
    lang,
  }
}

type Rec = Record<string, unknown>

function isRec(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function num(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
}

function numIn(v: unknown, fallback: number, l: Limits): number {
  return num(v, fallback, l.min, l.max)
}

function str(v: unknown, fallback: string, maxLength = 60): string {
  return typeof v === 'string' ? v.slice(0, maxLength) : fallback
}

function parsePrinter(v: unknown, fallback: PrinterProfile): PrinterProfile {
  const r = isRec(v) ? v : {}
  return {
    id: str(r.id, fallback.id),
    name: str(r.name, fallback.name),
    nozzleDiameter: numIn(r.nozzleDiameter, fallback.nozzleDiameter, PRINTER_LIMITS.nozzleDiameter),
    lineWidth: numIn(r.lineWidth, fallback.lineWidth, PRINTER_LIMITS.lineWidth),
    bedX: numIn(r.bedX, fallback.bedX, PRINTER_LIMITS.bed),
    bedY: numIn(r.bedY, fallback.bedY, PRINTER_LIMITS.bed),
    bedZ: numIn(r.bedZ, fallback.bedZ, PRINTER_LIMITS.bed),
  }
}

/** Turn unknown stored data into valid settings. Invalid or missing fields fall back to defaults. */
export function parseSettings(raw: unknown, lang: Lang, customShapeIds: readonly string[] = []): Settings {
  const d = defaultSettings(lang)
  if (!isRec(raw)) return d

  const preset = SHAPE_PRESETS.find((s) => s.id === raw.shapeId)
  const shapeId =
    preset || (typeof raw.shapeId === 'string' && customShapeIds.includes(raw.shapeId)) ? (raw.shapeId as string) : d.shapeId
  const p = isRec(raw.params) ? raw.params : {}
  const L = PARAM_LIMITS
  const wall = numIn(p.wall, d.params.wall, L.wall)
  const params: CutterParams = {
    wall,
    edge: Math.min(wall, numIn(p.edge, d.params.edge, L.edge)),
    height: numIn(p.height, d.params.height, L.height),
    flangeThickness: numIn(p.flangeThickness, d.params.flangeThickness, L.flangeThickness),
    flangeWidth: numIn(p.flangeWidth, d.params.flangeWidth, L.flangeWidth),
    taper: numIn(p.taper, d.params.taper, L.taper),
    taperSlices: Math.round(numIn(p.taperSlices, d.params.taperSlices, ADVANCED_LIMITS.taperSlices)),
    clearance: numIn(p.clearance, d.params.clearance, L.clearance),
  }

  const t = isRec(raw.thresholds) ? raw.thresholds : {}
  const A = ADVANCED_LIMITS
  const thresholds: WarningThresholds = {
    ...d.thresholds,
    minWallLines: numIn(t.minWallLines, d.thresholds.minWallLines, A.minWallLines),
    minFeatureWidth: numIn(t.minFeatureWidth, d.thresholds.minFeatureWidth, A.minFeatureWidth),
    maxHeight: numIn(t.maxHeight, d.thresholds.maxHeight, A.maxHeight),
  }

  const o = isRec(raw.offset) ? raw.offset : {}
  const offset: OffsetOptions = {
    miterLimit: numIn(o.miterLimit, d.offset.miterLimit, A.miterLimit),
    arcTolerance: numIn(o.arcTolerance, d.offset.arcTolerance, A.arcTolerance),
    cleanDistance: numIn(o.cleanDistance, d.offset.cleanDistance, A.cleanDistance),
  }

  const savedPrinters = (Array.isArray(raw.savedPrinters) ? raw.savedPrinters : [])
    .slice(0, 50)
    .map((s) => parsePrinter(s, CUSTOM_PRINTER_BASE))
    .filter((s) => s.id !== CUSTOM_ID && !PRINTER_PROFILES.some((b) => b.id === s.id))
  const printerIds = [CUSTOM_ID, ...PRINTER_PROFILES.map((b) => b.id), ...savedPrinters.map((s) => s.id)]

  return {
    shapeId,
    sizeMode: raw.sizeMode === 'height' ? 'height' : 'width',
    size: numIn(raw.size, SHAPE_PRESETS.find((s) => s.id === shapeId)?.defaultWidth ?? 40, L.size),
    cornerRadius: numIn(raw.cornerRadius, 0, L.cornerRadius),
    params,
    printerId: typeof raw.printerId === 'string' && printerIds.includes(raw.printerId) ? raw.printerId : d.printerId,
    customPrinter: { ...parsePrinter(raw.customPrinter, d.customPrinter), id: CUSTOM_ID, name: 'Custom' },
    savedPrinters,
    materialId: MATERIAL_IDS.some((m) => m === raw.materialId) ? (raw.materialId as string) : d.materialId,
    customMaterialName: str(raw.customMaterialName, ''),
    thresholds,
    offset,
    lang: isLang(raw.lang) ? raw.lang : lang,
  }
}

export function resolvePrinter(s: Settings): PrinterProfile {
  if (s.printerId === CUSTOM_ID) return s.customPrinter
  return PRINTER_PROFILES.find((p) => p.id === s.printerId) ?? s.savedPrinters.find((p) => p.id === s.printerId) ?? s.customPrinter
}

type ReadStorage = Pick<Storage, 'getItem'>
type WriteStorage = Pick<Storage, 'setItem'>

export function loadSettings(
  storage: ReadStorage | undefined,
  browserLanguage: string | undefined,
  customShapeIds: readonly string[] = [],
): Settings {
  const lang = detectLanguage(browserLanguage)
  try {
    const raw = storage?.getItem(SETTINGS_KEY)
    return raw ? parseSettings(JSON.parse(raw), lang, customShapeIds) : defaultSettings(lang)
  } catch {
    return defaultSettings(lang)
  }
}

export function saveSettings(storage: WriteStorage | undefined, settings: Settings): void {
  try {
    storage?.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // Storage full or blocked: settings just won't persist.
  }
}
