import { useEffect, useMemo, useState } from 'react'
import { buildCutter, validateCutterParams } from '../geometry/cutter'
import { boundingBox } from '../geometry/outline'
import type { Mesh, Polygon } from '../geometry/types'
import { analyzeOutline, getWarnings, type Warning } from '../geometry/warnings'
import { isCustomShapeSimple, resolveOutline, type CustomShape } from '../shapes/customShape'
import { findSource, isCustomShape } from '../shapes/library'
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

export interface CutterResult {
  mesh: Mesh | null
  error: string | null
  /** The outline itself is unusable, so no mesh is built. */
  shapeProblem: ShapeProblem | null
  warnings: Warning[]
  /** Width of the inner outline in mm (used for the file name). */
  width: number
  /** Size in mm of the inner outline (with corner rounding), used for the read-only derived size. */
  outlineWidth: number
  outlineHeight: number
}

type Prepared = { outline: Polygon; problem: null } | { outline: null; problem: ShapeProblem }

/** Builds the outline, analysis, mesh and warnings. Slider drags are debounced; analysis is memoized. */
export function useCutter(settings: Settings, customShapes: readonly CustomShape[]): CutterResult {
  const s = useDebounced(settings, DEBOUNCE_MS)
  const shapes = useDebounced(customShapes, DEBOUNCE_MS)

  const source = useMemo(() => findSource(s.shapeId, shapes), [s.shapeId, shapes])
  const prepared = useMemo<Prepared>(() => {
    const custom = isCustomShape(source)
    if (custom && !isCustomShapeSimple(source)) return { outline: null, problem: 'selfIntersect' }
    try {
      const size = s.sizeMode === 'width' ? { width: s.size } : { height: s.size }
      return { outline: resolveOutline(source, size, custom ? undefined : s.cornerRadius), problem: null }
    } catch {
      return { outline: null, problem: 'invalid' }
    }
  }, [source, s.sizeMode, s.size, s.cornerRadius])
  const outline = prepared.outline

  const info = useMemo(() => (outline ? analyzeOutline(outline, s.thresholds, s.offset) : null), [outline, s.thresholds, s.offset])

  const built = useMemo(() => {
    if (!outline) return { mesh: null, error: null }
    const problems = validateCutterParams(s.params)
    if (problems.length > 0) return { mesh: null, error: problems.join('; ') }
    try {
      return { mesh: buildCutter(outline, s.params, s.offset), error: null }
    } catch (e) {
      return { mesh: null, error: e instanceof Error ? e.message : String(e) }
    }
  }, [outline, s.params, s.offset])

  const printer = resolvePrinter(s)
  const warnings = useMemo(
    () => (info ? getWarnings(s.params, info, printer, s.thresholds) : []),
    [s.params, info, printer, s.thresholds],
  )

  const box = outline ? boundingBox(outline) : null
  return {
    ...built,
    shapeProblem: prepared.problem,
    warnings,
    width: box?.width ?? 0,
    outlineWidth: box?.width ?? 0,
    outlineHeight: box?.height ?? 0,
  }
}
