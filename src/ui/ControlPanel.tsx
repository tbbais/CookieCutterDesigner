import { useI18n } from '../i18n/I18nContext'
import type { DictKey } from '../i18n/dictionaries'
import type { CustomShape } from '../shapes/customShape'
import type { ShapePreset } from '../shapes/presets'
import { BatchSection } from './BatchSection'
import { ProjectSection } from './ProjectSection'
import { ShapeSection, type ShapeActions } from './ShapeSection'
import type { Project } from '../shapes/projectFile'
import { DEFAULT_CUTTER_PARAMS, DEFAULT_STAMP_PARAMS } from '../config/defaults'
import type { CutterParams, StampParams } from '../geometry/types'
import type { StampResult } from '../geometry/stamp'
import { AdvancedSection } from './AdvancedSection'
import { MaterialSection } from './MaterialSection'
import { NumberField } from './NumberField'
import { PrinterSection } from './PrinterSection'
import { PusherSection } from './PusherSection'
import { RibsSection } from './RibsSection'
import { Section } from './Section'
import { PARAM_LIMITS as L, STAMP_LIMITS as SL, type Mode, type Settings, type SizeMode } from './settings'

interface Props {
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
  onResetAll: () => void
  shapeActions: ShapeActions
  source: ShapePreset | CustomShape
  /** Name used in file names. */
  shapeName: string
  /** Size of the inner outline in mm, for the read-only derived size. */
  outlineWidth: number
  outlineHeight: number
  /** Corner radius of the current shape (settings for presets, own for custom shapes). */
  cornerRadius: number
  onCornerRadius: (r: number) => void
  shapeProblem: boolean
  customShapes: readonly CustomShape[]
  onImportProject: (p: Project) => void
  /** Effective stamp block (it grows to keep the margin); null outside stamp mode. */
  stamp: StampResult | null
  lineCount: number
}

type SliderParam = 'wall' | 'edge' | 'height' | 'flangeThickness' | 'flangeWidth' | 'taper' | 'clearance'
const PARAM_ORDER: SliderParam[] = ['wall', 'edge', 'height', 'flangeThickness', 'flangeWidth', 'taper', 'clearance']
const STAMP_ORDER: (keyof StampParams)[] = [
  'blockWidth',
  'blockDepth',
  'blockHeight',
  'cornerRadius',
  'minMargin',
  'cavityDepth',
  'clearance',
  'draftPerMm',
  'sliceHeight',
  'notchRadius',
  'ribHeight',
]

export function ControlPanel({
  settings,
  onChange,
  onResetAll,
  shapeActions,
  source,
  shapeName,
  outlineWidth,
  outlineHeight,
  cornerRadius,
  onCornerRadius,
  shapeProblem,
  customShapes,
  onImportProject,
  stamp,
  lineCount,
}: Props) {
  const { t, fmt } = useI18n()
  const { params, sizeMode, size } = settings
  const derived = sizeMode === 'width' ? outlineHeight : outlineWidth

  const setParam = (key: SliderParam, value: number) => {
    const next: CutterParams = { ...params, [key]: value }
    // The cutting edge can never be thicker than the wall.
    if (key === 'wall') next.edge = Math.min(next.edge, value)
    onChange({ params: next })
  }

  const setStamp = (key: keyof StampParams, value: number) => {
    const next: StampParams = { ...settings.stamp, [key]: value }
    // The cavity must stay shallower than the block.
    if (key === 'blockHeight') next.cavityDepth = Math.min(next.cavityDepth, Math.max(SL.cavityDepth.min, value - SL.cavityDepth.min))
    onChange({ stamp: next })
  }
  const stampMode = settings.mode === 'stamp'

  return (
    <div className="panel">
      <div className="segmented" role="radiogroup" aria-label={t('mode.cutter')}>
        {(['cutter', 'stamp'] as Mode[]).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={settings.mode === m} className={settings.mode === m ? 'active' : ''} onClick={() => onChange({ mode: m })}>
            {t(m === 'cutter' ? 'mode.cutter' : 'mode.stamp')}
          </button>
        ))}
      </div>

      <ShapeSection shapeId={settings.shapeId} actions={shapeActions} />

      <Section
        title={t('size.title')}
        actions={
          <button type="button" className="link" onClick={() =>
              onChange(stampMode ? { stamp: { ...DEFAULT_STAMP_PARAMS } } : { params: { ...DEFAULT_CUTTER_PARAMS, taperSlices: params.taperSlices } })
            }>
            {t('button.resetDefaults')}
          </button>
        }
      >
        <div className="segmented" role="radiogroup">
          {(['width', 'height'] as SizeMode[]).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={sizeMode === m}
              className={sizeMode === m ? 'active' : ''}
              onClick={() => m !== sizeMode && onChange({ sizeMode: m, size: Math.round(derived * 2) / 2 })}
            >
              {t(m === 'width' ? 'size.byWidth' : 'size.byHeight')}
            </button>
          ))}
        </div>
        <NumberField label={t(sizeMode === 'width' ? 'size.byWidth' : 'size.byHeight')} value={size} {...L.size} onChange={(v) => onChange({ size: v })} />
        <NumberField
          readOnly
          slider={false}
          label={t(sizeMode === 'width' ? 'size.byHeight' : 'size.byWidth')}
          hint={t('size.follows')}
          value={derived}
          min={0}
          max={9999}
          step={0.1}
          onChange={undefined}
        />
        <NumberField label={t('size.cornerRadius')} value={cornerRadius} {...L.cornerRadius} onChange={onCornerRadius} />
        {!stampMode &&
          PARAM_ORDER.map((key) => (
            <NumberField
              key={key}
              label={t(`param.${key}` as DictKey)}
              value={params[key]}
              {...L[key]}
              max={key === 'edge' ? Math.max(L.edge.min, params.wall) : L[key].max}
              onChange={(v) => setParam(key, v)}
            />
          ))}
        {stampMode &&
          STAMP_ORDER.map((key) => (
            <NumberField
              key={key}
              label={t(`stamp.${key}` as DictKey)}
              value={settings.stamp[key]}
              {...SL[key]}
              max={key === 'cavityDepth' ? Math.max(SL.cavityDepth.min, settings.stamp.blockHeight - SL.cavityDepth.min) : SL[key].max}
              onChange={(v) => setStamp(key, v)}
            />
          ))}
        {stampMode && stamp && (
          <p className="muted" data-testid="stamp-effective">
            {t('stamp.effective', { w: fmt(stamp.blockWidth, 1), d: fmt(stamp.blockDepth, 1), h: fmt(stamp.blockHeight, 1) })}
          </p>
        )}
      </Section>

      {!stampMode && <PusherSection settings={settings} onChange={onChange} />}
      <RibsSection settings={settings} onChange={onChange} lineCount={lineCount} />

      <BatchSection source={source} name={shapeName} settings={settings} disabled={shapeProblem} />
      <PrinterSection settings={settings} onChange={onChange} />
      <MaterialSection settings={settings} onChange={onChange} />
      <AdvancedSection settings={settings} onChange={onChange} />

      <ProjectSection settings={settings} customShapes={customShapes} onImport={onImportProject} />

      <div className="panel-footer">
        <button type="button" className="danger" onClick={onResetAll}>
          {t('button.resetAll')}
        </button>
      </div>
    </div>
  )
}
