import { useI18n } from '../i18n/I18nContext'
import type { DictKey } from '../i18n/dictionaries'
import { NumberField } from './NumberField'
import { Section } from './Section'
import { RIB_LIMITS as L, type Settings } from './settings'

interface Props {
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
  lineCount: number
}

export function RibsSection({ settings, onChange, lineCount }: Props) {
  const { t } = useI18n()
  const { ribs, mode } = settings
  const set = (patch: Partial<typeof ribs>) => onChange({ ribs: { ...ribs, ...patch } })
  return (
    <Section title={t('ribs.title')} collapsible>
      <p className="muted">{t('ribs.note')}</p>
      <p className="muted">{t('ribs.count', { n: lineCount })}</p>
      <NumberField label={t('ribs.width')} value={ribs.ribWidth} {...L.ribWidth} onChange={(v) => set({ ribWidth: v })} />
      {mode === 'cutter' && (
        <>
          <NumberField label={t('ribs.headroom')} value={ribs.headroom} {...L.headroom} onChange={(v) => set({ headroom: v })} />
          <NumberField label={t('ribs.wallOverlap')} value={ribs.wallOverlap} {...L.wallOverlap} onChange={(v) => set({ wallOverlap: v })} />
        </>
      )}
      <div className="field">
        <label>{t('ribs.endType')}</label>
        <div className="segmented" role="radiogroup" aria-label={t('ribs.endType')}>
          {(['round', 'square'] as const).map((e) => (
            <button key={e} type="button" role="radio" aria-checked={ribs.endType === e} className={ribs.endType === e ? 'active' : ''} onClick={() => set({ endType: e })}>
              {t(`ribs.${e}` as DictKey)}
            </button>
          ))}
        </div>
      </div>
    </Section>
  )
}
