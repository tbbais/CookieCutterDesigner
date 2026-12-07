import { useEffect, useMemo, useState } from 'react'
import { validateCutterParams } from '../geometry/cutter'
import { validatePusherParams } from '../geometry/pusher'
import { validateStampParams, type StampResult } from '../geometry/stamp'
import { boundingBox } from '../geometry/outline'
import { analyzeOutline, getWarnings, type AnyWarning } from '../geometry/warnings'
import { isCustomShapeSimple, type CustomShape } from '../shapes/customShape'
import { findSource, isCustomShape } from '../shapes/library'
import { buildParts, modeWarnings, prepareShape, type BuiltPart, type PartsResult, type PreparedShape } from './model'
import { resolvePrinter, type Settings } from './settings'

const DEBOUNCE_MS = 150

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return debounced
}

export type ShapeProblem = 'selfIntersect' | 'invalid'

export interface ModelResult {
  /** The parts of the current mode: cutter (+ pusher) or stamp. Empty when nothing can be built. */
  parts: BuiltPart[]
  error: string | null
  /** The outline itself is unusable, so no mesh is built. */
  shapeProblem: ShapeProblem | null
  warnings: AnyWarning[]
  /** Effective block of the stamp (it grows to keep the margin), null outside stamp mode. */
  stamp: StampResult | null
  /** Width of the inner outline in mm (used for the file names). */
  width: number
  /** Size in mm of the inner outline (with corner rounding), used for the read-only derived size. */
  outlineWidth: number
  outlineHeight: number
  /** Number of detail lines of the current shape. */
  lineCount: number
}

type Prepared = { shape: PreparedShape; problem: null } | { shape: null; problem: ShapeProblem }

const EMPTY: PartsResult = { parts: [], warnings: [], stamp: null, pusher: null }

/** Builds the outline, analysis, parts and warnings. Slider drags are debounced; analysis is memoized. */
export function useModel(settings: Settings, customShapes: readonly CustomShape[]): ModelResult {
  const s = useDebounced(settings, DEBOUNCE_MS)
  const shapes = useDebounced(customShapes, DEBOUNCE_MS)

  const source = useMemo(() => findSource(s.shapeId, shapes), [s.shapeId, shapes])
  const prepared = useMemo<Prepared>(() => {
    if (isCustomShape(source) && !isCustomShapeSimple(source)) return { shape: null, problem: 'selfIntersect' }
    try {
      const size = s.sizeMode === 'width' ? { width: s.size } : { height: s.size }
      return { shape: prepareShape(source, size, s.cornerRadius), problem: null }
    } catch {
      return { shape: null, problem: 'invalid' }
    }
  }, [source, s.sizeMode, s.size, s.cornerRadius])
  const shape = prepared.shape
  const outline = shape?.outline ?? null

  const info = useMemo(() => (outline ? analyzeOutline(outline, s.thresholds, s.offset) : null), [outline, s.thresholds, s.offset])

  // Rebuild only what changed: the settings of the other mode do not invalidate this one.
  const built = useMemo<{ result: PartsResult; error: string | null }>(() => {
    if (!shape) return { result: EMPTY, error: null }
    const problems = [
      ...(s.mode === 'stamp' ? validateStampParams(s.stamp) : validateCutterParams(s.params)),
      ...(s.mode === 'cutter' && s.pusherEnabled ? validatePusherParams({ ...s.pusher, clearance: s.params.clearance }) : []),
    ]
    if (problems.length > 0) return { result: EMPTY, error: problems.join('; ') }
    try {
      return { result: buildParts(shape, s), error: null }
    } catch (e) {
      return { result: EMPTY, error: e instanceof Error ? e.message : String(e) }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    shape,
    s.mode,
    s.offset,
    s.ribs,
    s.mirrorForUse,
    s.mode === 'stamp' ? s.stamp : s.params,
    s.mode === 'stamp' ? null : s.pusherEnabled,
    s.mode === 'stamp' ? null : s.pusher,
  ])

  const printer = resolvePrinter(s)
  const warnings = useMemo<AnyWarning[]>(() => {
    if (!info || !shape || built.error) return []
    const base = s.mode === 'cutter' ? getWarnings(s.params, info, printer, s.thresholds) : []
    return [...base, ...modeWarnings(shape, s, built.result)]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, shape, built, printer, s.mode, s.params, s.thresholds, s.stamp, s.pusher, s.pusherEnabled, s.ribs, s.offset, s.exportFormat])

  const box = outline ? boundingBox(outline) : null
  return {
    parts: built.result.parts,
    error: built.error,
    shapeProblem: prepared.problem,
    warnings,
    stamp: built.result.stamp,
    width: box?.width ?? 0,
    outlineWidth: box?.width ?? 0,
    outlineHeight: box?.height ?? 0,
    lineCount: isCustomShape(source) ? (source.details?.length ?? 0) : 0,
  }
}
