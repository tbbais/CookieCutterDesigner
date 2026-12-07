import { Suspense, lazy, useCallback, useState } from 'react'
import { exportDownload } from '../export/files'
import { boundingBox } from '../geometry/outline'
import { LANGUAGES, type DictKey, type Lang } from '../i18n/dictionaries'
import { useI18n } from '../i18n/I18nContext'
import {
  clampCornerRadius,
  customShapeFromOutline,
  customShapeFromPreset,
  resolveCustomShapeRaw,
  type CustomShape,
} from '../shapes/customShape'
import { createBlobShape, findSource, isCustomShape, newShapeId } from '../shapes/library'
import { getPreset, SHAPE_PRESETS } from '../shapes/presets'
import { MAX_CUSTOM_SHAPES, type Project } from '../shapes/projectFile'
import { importSvgToWidth } from '../shapes/svgImport'
import { ControlPanel } from './ControlPanel'
import { downloadBlob } from './download'
import { PointEditor } from './PointEditor'
import { PARAM_LIMITS, resolvePrinter, type ExportFormat, type Settings } from './settings'
import type { ShapeActions } from './ShapeSection'
import { useModel } from './useModel'
import type { ViewerPart } from './Viewer'
import { WarningsPanel } from './WarningsPanel'

export type StageView = 'preview' | 'edit'

interface Props {
  settings: Settings
  onChange: (p: Partial<Settings>) => void
  onResetAll: () => void
  customShapes: CustomShape[]
  setCustomShapes: (update: (prev: CustomShape[]) => CustomShape[]) => void
  onImportProject: (project: Project) => void
  initialView?: StageView
}

/** A sensible starting width (mm) for a custom shape: its own drawing width, within the size limits. */
function defaultWidthOf(shape: CustomShape): number {
  const w = boundingBox(resolveCustomShapeRaw(shape)).width
  const { min, max } = PARAM_LIMITS.size
  return Math.min(max, Math.max(min, Math.round(w * 2) / 2))
}

const Viewer = lazy(() => import('./Viewer').then((m) => ({ default: m.Viewer })))
const PhotoImport = lazy(() => import('./PhotoImport').then((m) => ({ default: m.PhotoImport })))

export function Designer({ settings, onChange, onResetAll, customShapes, setCustomShapes, onImportProject, initialView = 'preview' }: Props) {
  const { t } = useI18n()
  const [view, setView] = useState<StageView>(initialView)
  const [notice, setNotice] = useState<string | null>(null)
  const [svgWidth, setSvgWidth] = useState(40)
  const [svgTolerance, setSvgTolerance] = useState(0.05)
  const [dragging, setDragging] = useState(false)
  const [photoFile, setPhotoFile] = useState<File | null>(null)

  const result = useModel(settings, customShapes)
  const printer = resolvePrinter(settings)
  const source = findSource(settings.shapeId, customShapes)
  const custom = isCustomShape(source) ? source : null
  const shapeName = custom ? custom.name : source.id
  const cornerRadius = custom ? custom.cornerRadius : settings.cornerRadius

  const updateShape = useCallback(
    (shape: CustomShape) => setCustomShapes((prev) => prev.map((s) => (s.id === shape.id ? shape : s))),
    [setCustomShapes],
  )

  const select = (id: string) => {
    const c = customShapes.find((s) => s.id === id)
    onChange({ shapeId: id, sizeMode: 'width', size: c ? defaultWidthOf(c) : getPreset(id).defaultWidth })
  }

  /** Add a shape and select it. `size` is the width to show it at; omitted keeps the current size. */
  const addShape = (shape: CustomShape, size?: number): boolean => {
    if (customShapes.length >= MAX_CUSTOM_SHAPES) {
      setNotice(t('shape.tooMany', { max: MAX_CUSTOM_SHAPES }))
      return false
    }
    setCustomShapes((prev) => [...prev, shape])
    onChange(size === undefined ? { shapeId: shape.id } : { shapeId: shape.id, sizeMode: 'width', size })
    setNotice(null)
    return true
  }

  const newShape = () => {
    const shape = createBlobShape(newShapeId(), t('shape.defaultName'))
    if (addShape(shape, defaultWidthOf(shape))) setView('edit')
  }

  const editCopy = () => {
    if (isCustomShape(source)) return
    const shape = customShapeFromPreset(source, { id: newShapeId(), name: t(`shape.${source.id}` as DictKey) })
    shape.cornerRadius = clampCornerRadius(settings.cornerRadius)
    if (addShape(shape)) setView('edit')
  }

  const duplicate = (id: string) => {
    const s = customShapes.find((c) => c.id === id)
    if (s) addShape({ ...s, id: newShapeId(), name: `${s.name} ${t('shape.copySuffix')}`.slice(0, 60), points: s.points.map((p) => [p[0], p[1]]), details: s.details?.map((l) => l.map((p) => [p[0], p[1]] as const)) })
  }

  const remove = (id: string) => {
    const s = customShapes.find((c) => c.id === id)
    if (!s || !window.confirm(t('shape.confirmDelete', { name: s.name }))) return
    setCustomShapes((prev) => prev.filter((c) => c.id !== id))
    if (settings.shapeId === id) select(SHAPE_PRESETS[0]!.id)
  }

  const importSvgFile = async (file: File) => {
    if (!/\.svg$/i.test(file.name) && file.type !== 'image/svg+xml') {
      setNotice(t('svg.error.notSvg'))
      return
    }
    let text: string
    try {
      text = await file.text()
    } catch {
      setNotice(t('file.readError'))
      return
    }
    const r = importSvgToWidth(text, svgWidth, svgTolerance)
    if (!r.ok) {
      setNotice(t(`svg.error.${r.error}` as DictKey))
      return
    }
    const name = file.name.replace(/\.svg$/i, '').trim().slice(0, 60) || t('shape.defaultName')
    addShape(customShapeFromOutline(r.polygon, { id: newShapeId(), name, source: 'svg' }), svgWidth)
  }

  /** Drop or choose: SVG goes to the SVG import, other images open the photo dialog. */
  const importAnyFile = (file: File) => {
    if (file.type.startsWith('image/') && file.type !== 'image/svg+xml' && !/\.svg$/i.test(file.name)) setPhotoFile(file)
    else void importSvgFile(file)
  }

  const shapeActions: ShapeActions = {
    customShapes,
    onSelect: select,
    onNew: newShape,
    onEditCopy: editCopy,
    onRename: (id, name) => {
      const s = customShapes.find((c) => c.id === id)
      if (s) updateShape({ ...s, name })
    },
    onDuplicate: duplicate,
    onDelete: remove,
    onImportFile: (f) => void importSvgFile(f),
    onImportPhoto: importAnyFile,
    svgWidth,
    svgTolerance,
    onSvgOptions: (o) => {
      if (o.width !== undefined) setSvgWidth(o.width)
      if (o.tolerance !== undefined) setSvgTolerance(o.tolerance)
    },
    notice,
    onDismissNotice: () => setNotice(null),
  }

  const format: ExportFormat = settings.exportFormat
  const exportLabel = format === '3mf' ? t('export.3mf') : result.parts.length > 1 ? t('export.stlZip') : t('export.stl')
  const exportCurrent = async () => {
    if (result.parts.length === 0) return
    try {
      const file = await exportDownload(result.parts, shapeName, result.width, format)
      downloadBlob(file.blob, file.fileName, file.mime)
    } catch (e) {
      setNotice(t('export.error', { details: e instanceof Error ? e.message : String(e) }))
    }
  }

  // The preview shows the parts of the current mode; with a pusher you can pick which one.
  const showPart = (kind: string) => settings.mode === 'stamp' || settings.partView === 'both' || settings.partView === kind
  const viewerParts: ViewerPart[] = result.parts
    .filter((p) => showPart(p.kind))
    .map((p) => ({ id: p.kind, mesh: p.mesh, color: p.kind === 'pusher' ? '#6fa8d6' : '#e9a46a' }))
  const notes = viewerParts.map((p) => {
    const base = t(p.id === 'stamp' ? 'viewer.printNoteStamp' : p.id === 'pusher' ? 'viewer.printNotePusher' : 'viewer.printNote')
    return settings.mirrorForUse && p.id !== 'pusher' ? `${base} ${t('viewer.mirrored')}` : base
  })
  // Derived from the built parts (not the settings) so the camera frames the new bounds, not the stale ones.
  const frameKey = `${settings.shapeId}|${viewerParts.map((p) => p.id).join('+')}`

  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files')

  return (
    <div
      className="app"
      onDragOver={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (e.relatedTarget === null) setDragging(false)
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        setDragging(false)
        const file = e.dataTransfer.files[0]
        if (file) importAnyFile(file)
      }}
    >
      <header className="topbar">
        <h1>{t('app.title')}</h1>
        <div className="topbar-actions">
          <select aria-label={t('header.language')} value={settings.lang} onChange={(e) => onChange({ lang: e.target.value as Lang })}>
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {l.toUpperCase()}
              </option>
            ))}
          </select>
          <select aria-label={t('export.format')} value={format} onChange={(e) => onChange({ exportFormat: e.target.value as ExportFormat })}>
            <option value="stl">STL</option>
            <option value="3mf">3MF</option>
          </select>
          <button type="button" className="primary" onClick={() => void exportCurrent()} disabled={result.parts.length === 0}>
            {exportLabel}
          </button>
        </div>
      </header>
      <main className="layout">
        <div className="stage">
          <div className="stage-bar">
            <div className="segmented" role="tablist">
              {(['preview', 'edit'] as StageView[]).map((v) => (
                <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? 'active' : ''} onClick={() => setView(v)}>
                  {t(v === 'preview' ? 'stage.preview' : 'stage.edit')}
                </button>
              ))}
            </div>
          </div>
          <div className="stage-body">
            {view === 'preview' ? (
              <Suspense fallback={<div className="stage-empty" aria-busy="true" />}>
              <Viewer
                parts={viewerParts}
                notes={notes}
                tilt={settings.mode === 'stamp' ? 1.7 : 0.85}
                bedX={printer.bedX}
                bedY={printer.bedY}
                frameKey={frameKey}
                error={result.error ?? result.shapeProblem}
                errorText={result.shapeProblem === 'selfIntersect' ? t('viewer.selfIntersect') : undefined}
              />
              </Suspense>
            ) : custom ? (
              <PointEditor key={custom.id} shape={custom} onChange={updateShape} />
            ) : (
              <div className="stage-empty">
                <p>{t('editor.presetNote')}</p>
                <button type="button" className="primary" onClick={editCopy}>
                  {t('shape.editCopy')}
                </button>
              </div>
            )}
          </div>
        </div>
        <aside className="sidebar">
          <WarningsPanel warnings={result.warnings} error={result.error} selfIntersect={result.shapeProblem === 'selfIntersect'} />
          <ControlPanel
            settings={settings}
            onChange={onChange}
            onResetAll={onResetAll}
            shapeActions={shapeActions}
            source={source}
            shapeName={shapeName}
            outlineWidth={result.outlineWidth}
            outlineHeight={result.outlineHeight}
            cornerRadius={cornerRadius}
            onCornerRadius={(r) => (custom ? updateShape({ ...custom, cornerRadius: clampCornerRadius(r) }) : onChange({ cornerRadius: r }))}
            shapeProblem={result.shapeProblem !== null}
            customShapes={customShapes}
            onImportProject={onImportProject}
            stamp={result.stamp}
            lineCount={result.lineCount}
          />
        </aside>
      </main>
      {dragging && <div className="drop-overlay">{t('svg.drop')}</div>}
      {photoFile && (
        <Suspense fallback={null}>
        <PhotoImport
          file={photoFile}
          initialWidth={svgWidth}
          onClose={() => setPhotoFile(null)}
          onUse={(shape, width) => {
            addShape(shape, width)
            setPhotoFile(null)
          }}
        />
        </Suspense>
      )}
    </div>
  )
}
