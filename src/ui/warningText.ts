import type { AnyWarning } from '../geometry/warnings'
import { translate, formatNumber, type DictKey, type Lang } from '../i18n/dictionaries'

export type WarningLevel = 'hint' | 'warning'

export interface WarningMessage {
  code: AnyWarning['code']
  level: WarningLevel
  text: string
}

/** Narrow features are common (cat ear tips), so they are shown as a gentle hint. */
export function warningLevel(w: AnyWarning): WarningLevel {
  return w.code === 'featureTooNarrow' || w.code === 'stampBlockGrown' || w.code === 'pusherHandleShrunk' || w.code === 'combinedExceedsBed' ? 'hint' : 'warning'
}

export function warningText(w: AnyWarning, lang: Lang): string {
  const f = (n: number, digits = 2) => formatNumber(n, lang, digits)
  const t = (key: DictKey, vars: Record<string, string | number>) => translate(lang, key, vars)
  switch (w.code) {
    case 'wallTooThin':
      return t('warn.wallTooThin', { wall: f(w.wall), minWall: f(w.minWall) })
    case 'wallNotMultiple':
      return t('warn.wallNotMultiple', {
        wall: f(w.wall),
        lineWidth: f(w.lineWidth),
        a: f(w.suggestions[0]),
        b: f(w.suggestions[1]),
      })
    case 'featureTooNarrow':
      return t('warn.featureTooNarrow', { width: f(w.width), threshold: f(w.threshold) })
    case 'heightTooHigh':
      return t('warn.heightTooHigh', { height: f(w.height, 1), threshold: f(w.threshold, 1) })
    case 'exceedsBed':
      return t('warn.exceedsBed', {
        footprintX: f(w.footprintX, 1),
        footprintY: f(w.footprintY, 1),
        bedX: f(w.bedX, 0),
        bedY: f(w.bedY, 0),
      })
    case 'exceedsBedHeight':
      return t('warn.exceedsBedHeight', { height: f(w.height, 1), bedZ: f(w.bedZ, 0) })
    case 'stampBlockGrown':
      return t('warn.stampBlockGrown', {
        requestedWidth: f(w.requestedWidth, 1),
        requestedDepth: f(w.requestedDepth, 1),
        blockWidth: f(w.blockWidth, 1),
        blockDepth: f(w.blockDepth, 1),
      })
    case 'cavityTooShallow':
      return t('warn.cavityTooShallow', { depth: f(w.depth, 1), minDepth: f(w.minDepth, 1) })
    case 'stampFloorThin':
      return t('warn.stampFloorThin', { floor: f(w.floor, 1), minFloor: f(w.minFloor, 1) })
    case 'stampNotchThin':
      return t('warn.stampNotchThin', { wall: f(w.wall, 1), minWall: f(w.minWall, 1) })
    case 'stampExceedsBed':
      return t('warn.stampExceedsBed', { blockWidth: f(w.blockWidth, 1), blockDepth: f(w.blockDepth, 1), bedX: f(w.bedX, 0), bedY: f(w.bedY, 0) })
    case 'pusherHandleShrunk':
      return t('warn.pusherHandleShrunk', { requested: f(w.requested, 1), actual: f(w.actual, 1) })
    case 'pusherTooSmall':
      return t('warn.pusherTooSmall', { inscribedDiameter: f(w.inscribedDiameter, 1), minDiameter: f(w.minDiameter, 1) })
    case 'pusherSplit':
      return t('warn.pusherSplit', { pieces: w.pieces })
    case 'pusherThin':
      return t('warn.pusherThin', { width: f(w.width), threshold: f(w.threshold) })
    case 'ribTooThin':
      return t('warn.ribTooThin', { ribWidth: f(w.ribWidth), minWidth: f(w.minWidth) })
    case 'ribTooTall':
      return t('warn.ribTooTall', { ribHeight: f(w.ribHeight, 1), maxHeight: f(w.maxHeight, 1) })
    case 'combinedExceedsBed':
      return t('warn.combinedExceedsBed', { footprintX: f(w.footprintX, 1), footprintY: f(w.footprintY, 1), bedX: f(w.bedX, 0), bedY: f(w.bedY, 0) })
    case 'ribsOutside':
      return t('warn.ribsOutside', { outside: w.outside, total: w.total })
  }
}

export function describeWarnings(warnings: AnyWarning[], lang: Lang): WarningMessage[] {
  return warnings.map((w) => ({ code: w.code, level: warningLevel(w), text: warningText(w, lang) }))
}
