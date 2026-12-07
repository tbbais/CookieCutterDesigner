import { useI18n } from '../i18n/I18nContext'
import type { DictKey } from '../i18n/dictionaries'
import { NumberField } from './NumberField'
import { Section } from './Section'
import { PUSHER_LIMITS as L, type PartView, type Settings } from './settings'

interface Props {
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
}

const PARAMS = ['thickness', 'gap', 'handleDiameter', 'handleHeight'] as const
const VIEWS: PartView[] = ['cutter', 'pusher', 'both']

export function PusherSection({ settings, onChange }: Props) {
  const { t } = useI18n()
  const { pusher, pusherEnabled, partView } = settings
  return (
    <Section title={t('pusher.title')}>
      <label className="check">
        <input type="checkbox" checked={pusherEnabled} onChange={(e) => onChange({ pusherEnabled: e.target.checked })} />
        {t('pusher.enable')}
      </label>
      {pusherEnabled && (
        <>
          <p className="muted">{t('pusher.note')}</p>
          <div className="field">
            <label>{t('pusher.view')}</label>
            <div className="segmented" role="radiogroup" aria-label={t('pusher.view')}>
              {VIEWS.map((v) => (
                <button key={v} type="button" role="radio" aria-checked={partView === v} className={partView === v ? 'active' : ''} onClick={() => onChange({ partView: v })}>
                  {t(`view.${v}` as DictKey)}
                </button>
              ))}
            </div>
          </div>
          {PARAMS.map((key) => (
            <NumberField
              key={key}
              label={t(`pusher.${key}` as DictKey)}
              value={pusher[key]}
              {...L[key]}
              onChange={(v) => onChange({ pusher: { ...pusher, [key]: v } })}
            />
          ))}
        </>
      )}
    </Section>
  )
}
