import { useI18n } from '../i18n/I18nContext'
import type { DictKey } from '../i18n/dictionaries'
import type { CustomShape } from '../shapes/customShape'
import type { ShapePreset } from '../shapes/presets'
import { BatchSection } from './BatchSection'
import { ProjectSection } from './ProjectSection'
import { ShapeSection, type ShapeActions } from './ShapeSection'
import type { Project } from '../shapes/projectFile'
import { DEFAULT_CUTTER_PARAMS } from '../config/defaults'
import type { CutterParams } from '../geometry/types'
import { AdvancedSection } from './AdvancedSection'
import { MaterialSection } from './MaterialSection'
import { NumberField } from './NumberField'
import { PrinterSection } from './PrinterSection'
import { Section } from './Section'
import { PARAM_LIMITS as L, type Settings, type SizeMode } from './settings'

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
}

type SliderParam = 'wall' | 'edge' | 'height' | 'flangeThickness' | 'flangeWidth' | 'taper' | 'clearance'
const PARAM_ORDER: SliderParam[] = ['wall', 'edge', 'height', 'flangeThickness', 'flangeWidth', 'taper', 'clearance']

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
}: Props) {
  const { t } = useI18n()
  const { params, sizeMode, size } = settings
  const derived = sizeMode === 'width' ? outlineHeight : outlineWidth

  const setParam = (key: SliderParam, value: number) => {
    const next: CutterParams = { ...params, [key]: value }
    // The cutting edge can never be thicker than the wall.
    if (key === 'wall') next.edge = Math.min(next.edge, value)
    onChange({ params: next })
  }

  return (
    <div className="panel">
      <ShapeSection shapeId={settings.shapeId} actions={shapeActions} />

      <Section
        title={t('size.title')}
        actions={
          <button type="button" className="link" onClick={() => onChange({ params: { ...DEFAULT_CUTTER_PARAMS, taperSlices: params.taperSlices } })}>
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
        {PARAM_ORDER.map((key) => (
          <NumberField
            key={key}
            label={t(`param.${key}` as DictKey)}
            value={params[key]}
            {...L[key]}
            max={key === 'edge' ? Math.max(L.edge.min, params.wall) : L[key].max}
            onChange={(v) => setParam(key, v)}
          />
        ))}
      </Section>

      <BatchSection
        source={source}
        name={shapeName}
        params={params}
        offset={settings.offset}
        presetCornerRadius={settings.cornerRadius}
        disabled={shapeProblem}
      />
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
