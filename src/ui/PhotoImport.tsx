import { useEffect, useMemo, useRef, useState } from 'react'
import { scaleToWidth } from '../geometry/outline'
import type { Polygon } from '../geometry/types'
import { useI18n } from '../i18n/I18nContext'
import type { DictKey } from '../i18n/dictionaries'
import { customShapeFromOutline, type CustomShape } from '../shapes/customShape'
import { newShapeId } from '../shapes/library'
import {
  DEFAULT_TRACE_OPTIONS,
  autoThreshold,
  binarize,
  downscaleImage,
  traceImage,
  type RgbaImage,
  type TraceResult,
} from '../shapes/imageTrace'
import { hasTransparency, loadImageData } from './loadImage'
import { NumberField } from './NumberField'

const WORK_SIZE = DEFAULT_TRACE_OPTIONS.maxSize

export const PHOTO_LIMITS = {
  threshold: { min: 0, max: 255, step: 1 },
  blur: { min: 0, max: 3, step: 1 },
  tolerance: { min: 0.2, max: 5, step: 0.1 },
  width: { min: 10, max: 150, step: 0.5 },
}

interface Props {
  file: File
  /** Target width (mm) to start with. */
  initialWidth: number
  onUse: (shape: CustomShape, width: number) => void
  onClose: () => void
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return v
}

const baseName = (name: string) => name.replace(/\.[a-z0-9]+$/i, '').trim().slice(0, 60)

const pathOf = (poly: Polygon) => `M${poly.map((p) => `${p[0]} ${-p[1]}`).join('L')}Z`

export function PhotoImport({ file, initialWidth, onUse, onClose }: Props) {
  const { t, fmt } = useI18n()
  const [image, setImage] = useState<RgbaImage | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [alpha, setAlpha] = useState(false)
  const [threshold, setThreshold] = useState(DEFAULT_TRACE_OPTIONS.threshold)
  const [invert, setInvert] = useState(false)
  const [useAlpha, setUseAlpha] = useState(false)
  const [blur, setBlur] = useState(DEFAULT_TRACE_OPTIONS.blur)
  const [tolerance, setTolerance] = useState(DEFAULT_TRACE_OPTIONS.tolerance)
  const [width, setWidth] = useState(initialWidth)
  const canvas = useRef<HTMLCanvasElement>(null)

  // Load once per file.
  useEffect(() => {
    let cancelled = false
    setImage(null)
    setLoadError(false)
    loadImageData(file).then(
      (img) => {
        if (cancelled) return
        const a = hasTransparency(img)
        const work = downscaleImage(img, WORK_SIZE)
        setAlpha(a)
        setUseAlpha(a)
        setThreshold(autoThreshold(work, a))
        setImage(img)
      },
      () => !cancelled && setLoadError(true),
    )
    return () => {
      cancelled = true
    }
  }, [file])

  // Everything below works on the same downscaled image the tracer uses.
  const work = useMemo(() => (image ? downscaleImage(image, WORK_SIZE) : null), [image])
  const opts = useDebounced({ threshold, invert, useAlpha: alpha && useAlpha, blur, tolerance }, 200)

  // Preview: the image with the mask painted over it.
  useEffect(() => {
    const c = canvas.current
    if (!c || !work) return
    c.width = work.width
    c.height = work.height
    const ctx = c.getContext('2d')
    if (!ctx) return
    const mask = binarize(work, opts)
    const out = new Uint8ClampedArray(work.data)
    for (let p = 0; p < mask.length; p++) {
      const i = p * 4
      const a = out[i + 3]! / 255
      // Show transparent areas as a light checker-free grey so the mask stays visible.
      const bg = 235
      for (let k = 0; k < 3; k++) out[i + k] = out[i + k]! * a + bg * (1 - a)
      out[i + 3] = 255
      if (mask[p]) {
        out[i] = out[i]! * 0.45 + 217 * 0.55
        out[i + 1] = out[i + 1]! * 0.45 + 115 * 0.55
        out[i + 2] = out[i + 2]! * 0.45 + 43 * 0.55
      }
    }
    ctx.putImageData(new ImageData(out, work.width, work.height), 0, 0)
  }, [work, opts])

  const trace = useMemo<TraceResult | null>(() => (work ? traceImage(work, { ...opts, maxSize: WORK_SIZE }) : null), [work, opts])

  const outline = trace?.ok ? trace.polygon : null
  const box = useMemo(() => {
    if (!outline) return null
    const xs = outline.map((p) => p[0])
    const ys = outline.map((p) => -p[1])
    const minX = Math.min(...xs)
    const minY = Math.min(...ys)
    const w = Math.max(...xs) - minX
    const h = Math.max(...ys) - minY
    const m = Math.max(w, h) * 0.06
    return { viewBox: `${minX - m} ${minY - m} ${w + 2 * m} ${h + 2 * m}`, aspect: h / w }
  }, [outline])
  const heightMm = box ? width * box.aspect : 0

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const use = () => {
    if (!outline) return
    const name = baseName(file.name) || t('shape.defaultName')
    onUse(customShapeFromOutline(scaleToWidth(outline, width), { id: newShapeId(), name, source: 'photo' }), width)
  }

  const error = trace && !trace.ok ? t(`photo.error.${trace.error}` as DictKey) : null

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={t('photo.title')}>
        <div className="section-head">
          <h2>{t('photo.title')}</h2>
        </div>
        {loadError ? (
          <p className="callout callout-error">{t('photo.error.load')}</p>
        ) : !work ? (
          <p className="muted">{t('photo.loading')}</p>
        ) : (
          <div className="photo-body">
            <div className="photo-previews">
              <figure>
                <canvas ref={canvas} className="photo-canvas" aria-label={t('photo.image')} />
                <figcaption className="muted">{t('photo.image')}</figcaption>
              </figure>
              <figure>
                <div className="photo-outline">
                  {outline && box ? (
                    <svg viewBox={box.viewBox} aria-label={t('photo.outline')}>
                      <path d={pathOf(outline)} className="ed-fill ed-line" />
                    </svg>
                  ) : null}
                </div>
                <figcaption className="muted">
                  {t('photo.outline')}
                  {outline && ` (${fmt(width, 1)} x ${fmt(heightMm, 1)} mm, ${outline.length} ${t('photo.points')})`}
                </figcaption>
              </figure>
            </div>
            <div className="photo-controls">
              <NumberField slider label={t('photo.threshold')} unit="" value={threshold} {...PHOTO_LIMITS.threshold} onChange={setThreshold} />
              <div className="row">
                <button type="button" onClick={() => work && setThreshold(autoThreshold(work, alpha && useAlpha))}>
                  {t('photo.auto')}
                </button>
                <label className="check">
                  <input type="checkbox" checked={invert} onChange={(e) => setInvert(e.target.checked)} />
                  {t('photo.invert')}
                </label>
                <label className="check">
                  <input type="checkbox" checked={alpha && useAlpha} disabled={!alpha} onChange={(e) => setUseAlpha(e.target.checked)} />
                  {t('photo.useAlpha')}
                </label>
              </div>
              <NumberField label={t('photo.blur')} unit="px" value={blur} {...PHOTO_LIMITS.blur} onChange={(v) => setBlur(Math.round(v))} />
              <NumberField label={t('photo.tolerance')} unit="px" value={tolerance} {...PHOTO_LIMITS.tolerance} onChange={setTolerance} />
              <NumberField label={t('photo.width')} value={width} {...PHOTO_LIMITS.width} onChange={setWidth} />
              {trace?.ok && trace.touchesBorder && <p className="callout callout-hint">{t('photo.touchesBorder')}</p>}
              {error && <p className="callout callout-error">{error}</p>}
              <p className="muted">{t('photo.hint')}</p>
            </div>
          </div>
        )}
        <div className="row modal-actions">
          <button type="button" onClick={onClose}>
            {t('photo.cancel')}
          </button>
          <button type="button" className="primary" onClick={use} disabled={!outline}>
            {t('photo.use')}
          </button>
        </div>
      </div>
    </div>
  )
}
