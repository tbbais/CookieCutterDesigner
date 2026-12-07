import type { Warning } from '../geometry/warnings'
import { translate, formatNumber, type DictKey, type Lang } from '../i18n/dictionaries'

export type WarningLevel = 'hint' | 'warning'

export interface WarningMessage {
  code: Warning['code']
  level: WarningLevel
  text: string
}

/** Narrow features are common (cat ear tips), so they are shown as a gentle hint. */
export function warningLevel(w: Warning): WarningLevel {
  return w.code === 'featureTooNarrow' ? 'hint' : 'warning'
}

export function warningText(w: Warning, lang: Lang): string {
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
  }
}

export function describeWarnings(warnings: Warning[], lang: Lang): WarningMessage[] {
  return warnings.map((w) => ({ code: w.code, level: warningLevel(w), text: warningText(w, lang) }))
}
