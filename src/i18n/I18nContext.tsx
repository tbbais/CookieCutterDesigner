import { createContext, useContext } from 'react'
import { formatNumber, translate, type DictKey, type Lang } from './dictionaries'

export interface I18n {
  lang: Lang
  t: (key: DictKey, vars?: Record<string, string | number>) => string
  fmt: (value: number, digits?: number) => string
}

export function createI18n(lang: Lang): I18n {
  return {
    lang,
    t: (key, vars) => translate(lang, key, vars),
    fmt: (value, digits) => formatNumber(value, lang, digits),
  }
}

export const I18nContext = createContext<I18n>(createI18n('nl'))

export function useI18n(): I18n {
  return useContext(I18nContext)
}
