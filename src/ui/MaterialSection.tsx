import { MATERIAL_PROFILES } from '../config/printers'
import { useI18n } from '../i18n/I18nContext'
import type { DictKey } from '../i18n/dictionaries'
import { Section } from './Section'
import { CUSTOM_ID, type Settings } from './settings'

interface Props {
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
}

export function MaterialSection({ settings, onChange }: Props) {
  const { t } = useI18n()
  const noteKey = (settings.materialId === CUSTOM_ID ? 'material.note.custom' : `material.note.${settings.materialId}`) as DictKey
  return (
    <Section title={t('material.title')}>
      <div className="field">
        <label htmlFor="material-select">{t('material.title')}</label>
        <select id="material-select" value={settings.materialId} onChange={(e) => onChange({ materialId: e.target.value })}>
          {MATERIAL_PROFILES.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
          <option value={CUSTOM_ID}>{t('material.custom')}</option>
        </select>
      </div>
      {settings.materialId === CUSTOM_ID && (
        <input
          type="text"
          aria-label={t('material.customName')}
          placeholder={t('material.customName')}
          value={settings.customMaterialName}
          maxLength={40}
          onChange={(e) => onChange({ customMaterialName: e.target.value })}
        />
      )}
      <p className="muted">{t(noteKey)}</p>
      {settings.materialId === 'pla' && <p className="callout callout-warning">{t('material.plaWarning')}</p>}
    </Section>
  )
}
