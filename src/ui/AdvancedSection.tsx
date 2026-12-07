import { useI18n } from '../i18n/I18nContext'
import { NumberField } from './NumberField'
import { Section } from './Section'
import { ADVANCED_LIMITS as A, type Settings } from './settings'

interface Props {
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
}

export function AdvancedSection({ settings, onChange }: Props) {
  const { t } = useI18n()
  const { thresholds, offset, params } = settings
  const setThreshold = (patch: Partial<typeof thresholds>) => onChange({ thresholds: { ...thresholds, ...patch } })
  const setOffset = (patch: Partial<typeof offset>) => onChange({ offset: { ...offset, ...patch } })
  return (
    <Section title={t('advanced.title')} collapsible>
      <label className="check">
        <input type="checkbox" checked={settings.mirrorForUse} onChange={(e) => onChange({ mirrorForUse: e.target.checked })} />
        {t('adv.mirrorForUse')}
      </label>
      <p className="muted">{t('adv.mirrorForUseHint')}</p>
      <h3>{t('advanced.thresholds')}</h3>
      <NumberField slider={false} unit="x" label={t('adv.minWallLines')} value={thresholds.minWallLines} {...A.minWallLines} onChange={(v) => setThreshold({ minWallLines: v })} />
      <NumberField slider={false} label={t('adv.minFeatureWidth')} value={thresholds.minFeatureWidth} {...A.minFeatureWidth} onChange={(v) => setThreshold({ minFeatureWidth: v })} />
      <NumberField slider={false} label={t('adv.maxHeight')} value={thresholds.maxHeight} {...A.maxHeight} onChange={(v) => setThreshold({ maxHeight: v })} />
      <h3>{t('advanced.geometry')}</h3>
      <NumberField slider={false} unit="" label={t('adv.taperSlices')} value={params.taperSlices} {...A.taperSlices} onChange={(v) => onChange({ params: { ...params, taperSlices: Math.round(v) } })} />
      <NumberField slider={false} unit="x" label={t('adv.miterLimit')} value={offset.miterLimit} {...A.miterLimit} onChange={(v) => setOffset({ miterLimit: v })} />
      <NumberField slider={false} label={t('adv.arcTolerance')} value={offset.arcTolerance} {...A.arcTolerance} onChange={(v) => setOffset({ arcTolerance: v })} />
      <NumberField slider={false} label={t('adv.cleanDistance')} value={offset.cleanDistance} {...A.cleanDistance} onChange={(v) => setOffset({ cleanDistance: v })} />
    </Section>
  )
}
