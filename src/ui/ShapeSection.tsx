import { useRef } from 'react'
import { SHAPE_PRESETS } from '../shapes/presets'
import type { CustomShape } from '../shapes/customShape'
import { useI18n } from '../i18n/I18nContext'
import type { DictKey } from '../i18n/dictionaries'
import { NumberField } from './NumberField'
import { Section } from './Section'

export interface ShapeActions {
  customShapes: readonly CustomShape[]
  onSelect: (id: string) => void
  onNew: () => void
  onEditCopy: () => void
  onRename: (id: string, name: string) => void
  onDuplicate: (id: string) => void
  onDelete: (id: string) => void
  onImportFile: (file: File) => void
  /** An image file (not SVG) to trace into a shape. */
  onImportPhoto: (file: File) => void
  svgWidth: number
  svgTolerance: number
  onSvgOptions: (o: { width?: number; tolerance?: number }) => void
  notice: string | null
  onDismissNotice: () => void
}

export const SVG_LIMITS = {
  width: { min: 10, max: 150, step: 0.5 },
  tolerance: { min: 0.01, max: 1, step: 0.01 },
}

export function ShapeSection({ shapeId, actions: a }: { shapeId: string; actions: ShapeActions }) {
  const { t } = useI18n()
  const fileInput = useRef<HTMLInputElement>(null)
  const photoInput = useRef<HTMLInputElement>(null)
  const current = a.customShapes.find((s) => s.id === shapeId)

  return (
    <Section title={t('shape.title')}>
      <div className="shape-grid" role="radiogroup" aria-label={t('shape.title')}>
        {SHAPE_PRESETS.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={shapeId === s.id}
            className={`chip${shapeId === s.id ? ' chip-active' : ''}`}
            onClick={() => a.onSelect(s.id)}
          >
            {t(`shape.${s.id}` as DictKey)}
          </button>
        ))}
      </div>

      <h3>{t('shape.mine')}</h3>
      {a.customShapes.length === 0 ? (
        <p className="muted">{t('shape.mineEmpty')}</p>
      ) : (
        <div className="shape-grid" role="radiogroup" aria-label={t('shape.mine')}>
          {a.customShapes.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={shapeId === s.id}
              className={`chip${shapeId === s.id ? ' chip-active' : ''}`}
              onClick={() => a.onSelect(s.id)}
            >
              {s.name || '-'}
            </button>
          ))}
        </div>
      )}

      {current && (
        <div className="row">
          <input
            type="text"
            aria-label={t('shape.name')}
            value={current.name}
            maxLength={60}
            onChange={(e) => a.onRename(current.id, e.target.value)}
          />
          <button type="button" onClick={() => a.onDuplicate(current.id)}>
            {t('shape.duplicate')}
          </button>
          <button type="button" className="danger" onClick={() => a.onDelete(current.id)}>
            {t('shape.delete')}
          </button>
        </div>
      )}

      <div className="row">
        <button type="button" onClick={a.onNew}>
          {t('shape.new')}
        </button>
        {!current && (
          <button type="button" onClick={a.onEditCopy}>
            {t('shape.editCopy')}
          </button>
        )}
        <button type="button" onClick={() => fileInput.current?.click()}>
          {t('svg.title')}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".svg,image/svg+xml"
          hidden
          aria-label={t('svg.choose')}
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) a.onImportFile(file)
            e.target.value = ''
          }}
        />
      </div>

      <div className="row">
        <button type="button" onClick={() => photoInput.current?.click()}>
          {t('photo.title')}
        </button>
        <input
          ref={photoInput}
          type="file"
          accept="image/*"
          hidden
          aria-label={t('photo.choose')}
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) a.onImportPhoto(file)
            e.target.value = ''
          }}
        />
      </div>

      <details className="subsection">
        <summary>{t('svg.settings')}</summary>
        <div className="section-body">
          <NumberField label={t('svg.width')} value={a.svgWidth} {...SVG_LIMITS.width} onChange={(v) => a.onSvgOptions({ width: v })} />
          <NumberField
            label={t('svg.tolerance')}
            value={a.svgTolerance}
            {...SVG_LIMITS.tolerance}
            onChange={(v) => a.onSvgOptions({ tolerance: v })}
          />
          <p className="muted">{t('svg.hint')}</p>
        </div>
      </details>

      {a.notice && (
        <p className="callout callout-error notice" role="alert">
          <span>{a.notice}</span>
          <button type="button" className="link" onClick={a.onDismissNotice}>
            {t('shape.dismiss')}
          </button>
        </p>
      )}
    </Section>
  )
}
