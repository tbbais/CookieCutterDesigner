import type { AnyWarning } from '../geometry/warnings'
import { useI18n } from '../i18n/I18nContext'
import { Section } from './Section'
import { describeWarnings } from './warningText'

export function WarningsPanel({ warnings, error, selfIntersect }: { warnings: AnyWarning[]; error: string | null; selfIntersect?: boolean }) {
  const { t, lang } = useI18n()
  const messages = describeWarnings(warnings, lang)
  return (
    <Section title={t('warnings.title')}>
      {selfIntersect && <p className="callout callout-error">{t('warn.selfIntersect')}</p>}
      {error && <p className="callout callout-error">{t('error.invalid', { details: error })}</p>}
      {!error && !selfIntersect && messages.length === 0 && <p className="callout callout-ok">{t('warnings.ok')}</p>}
      {messages.map((m, i) => (
        <p key={`${m.code}-${i}`} className={`callout ${m.level === 'hint' ? 'callout-hint' : 'callout-warning'}`}>
          {m.text}
        </p>
      ))}
    </Section>
  )
}
