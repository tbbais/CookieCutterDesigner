import { useMemo, useState } from 'react'
import { BATCH_SIZE_LIMITS, buildBatchZip, parseSizeList, slugifyName } from '../export/batch'
import type { CutterParams, OffsetOptions } from '../geometry/types'
import { useI18n } from '../i18n/I18nContext'
import type { DictKey } from '../i18n/dictionaries'
import { resolveOutline } from '../shapes/customShape'
import type { CustomShape } from '../shapes/customShape'
import type { ShapePreset } from '../shapes/presets'
import { downloadBlob } from './download'
import { Section } from './Section'

interface Props {
  source: ShapePreset | CustomShape
  /** Used for the file names (the preset id or the custom shape name). */
  name: string
  params: CutterParams
  offset: OffsetOptions
  /** Corner radius for presets; custom shapes use their own. */
  presetCornerRadius: number
  disabled: boolean
}

export function BatchSection({ source, name, params, offset, presetCornerRadius, disabled }: Props) {
  const { t, fmt } = useI18n()
  const [text, setText] = useState('25, 30, 35, 45, 55')
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const parsed = useMemo(() => parseSizeList(text), [text])
  const busy = progress !== null

  const download = async () => {
    setError(null)
    setProgress({ done: 0, total: parsed.sizes.length })
    try {
      const radius = 'points' in source ? undefined : presetCornerRadius
      const blob = await buildBatchZip(
        (w) => resolveOutline(source, { width: w }, radius),
        parsed.sizes,
        params,
        name,
        { offset, onProgress: (done, total) => setProgress({ done, total }) },
      )
      downloadBlob(blob, `${slugifyName(name)}_sizes.zip`, 'application/zip')
    } catch (e) {
      setError(t('batch.error', { details: e instanceof Error ? e.message : String(e) }))
    } finally {
      setProgress(null)
    }
  }

  return (
    <Section title={t('batch.title')}>
      <div className="field">
        <label htmlFor="batch-sizes">{t('batch.sizes')}</label>
        <input id="batch-sizes" type="text" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
        <span className="field-hint">{t('batch.hint', { min: BATCH_SIZE_LIMITS.min, max: BATCH_SIZE_LIMITS.max })}</span>
      </div>
      <div className="shape-grid" aria-live="polite">
        {parsed.sizes.map((s) => (
          <span key={s} className="tag">
            {fmt(s, 2)} mm
          </span>
        ))}
        {parsed.invalid.map((i, n) => (
          <span key={`${i.text}-${n}`} className="tag tag-invalid">
            {i.text} ({t(`batch.invalid.${i.reason}` as DictKey)})
          </span>
        ))}
        {parsed.sizes.length === 0 && parsed.invalid.length === 0 && <span className="muted">{t('batch.none')}</span>}
      </div>
      <p className="muted">{t('batch.note')}</p>
      <div className="row">
        <button type="button" onClick={download} disabled={disabled || busy || parsed.sizes.length === 0}>
          {t('batch.download')}
        </button>
        {progress && (
          <>
            <progress value={progress.done} max={progress.total} />
            <span className="muted">{t('batch.progress', { done: progress.done, total: progress.total })}</span>
          </>
        )}
      </div>
      {error && <p className="callout callout-error">{error}</p>}
    </Section>
  )
}
