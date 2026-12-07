import { useCallback, useState } from 'react'
import { meshToBinarySTL } from '../export/stl'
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
import { downloadBlob, stlFileName } from './download'
import { PointEditor } from './PointEditor'
import { PARAM_LIMITS, resolvePrinter, type Settings } from './settings'
import type { ShapeActions } from './ShapeSection'
import { useCutter } from './useCutter'
import { Viewer } from './Viewer'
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

export function Designer({ settings, onChange, onResetAll, customShapes, setCustomShapes, onImportProject, initialView = 'preview' }: Props) {
  const { t } = useI18n()
  const [view, setView] = useState<StageView>(initialView)
  const [notice, setNotice] = useState<string | null>(null)
  const [svgWidth, setSvgWidth] = useState(40)
  const [svgTolerance, setSvgTolerance] = useState(0.05)
  const [dragging, setDragging] = useState(false)

  const result = useCutter(settings, customShapes)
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
    if (s) addShape({ ...s, id: newShapeId(), name: `${s.name} ${t('shape.copySuffix')}`.slice(0, 60), points: s.points.map((p) => [p[0], p[1]]) })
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
    svgWidth,
    svgTolerance,
    onSvgOptions: (o) => {
      if (o.width !== undefined) setSvgWidth(o.width)
      if (o.tolerance !== undefined) setSvgTolerance(o.tolerance)
    },
    notice,
    onDismissNotice: () => setNotice(null),
  }

  const exportStl = () => {
    if (!result.mesh) return
    downloadBlob(meshToBinarySTL(result.mesh), stlFileName(shapeName, result.width), 'model/stl')
  }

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
        if (file) void importSvgFile(file)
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
          <button type="button" className="primary" onClick={exportStl} disabled={!result.mesh}>
            {t('export.button')}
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
              <Viewer
                mesh={result.mesh}
                bedX={printer.bedX}
                bedY={printer.bedY}
                frameKey={settings.shapeId}
                error={result.error ?? result.shapeProblem}
                errorText={result.shapeProblem === 'selfIntersect' ? t('viewer.selfIntersect') : undefined}
              />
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
          />
        </aside>
      </main>
      {dragging && <div className="drop-overlay">{t('svg.drop')}</div>}
    </div>
  )
}
