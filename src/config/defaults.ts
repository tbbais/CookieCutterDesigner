import type { CutterParams, OffsetOptions } from '../geometry/types'

/** Default cutter dimensions in mm. Users can override all of them. */
export const DEFAULT_CUTTER_PARAMS: CutterParams = {
  wall: 1.2,
  edge: 0.6,
  height: 14,
  flangeThickness: 2,
  flangeWidth: 5,
  taper: 3,
  taperSlices: 6,
  clearance: 0.1,
}

export const DEFAULT_OFFSET_OPTIONS: OffsetOptions = {
  miterLimit: 10,
  arcTolerance: 0.02,
  cleanDistance: 0.01,
}

export interface WarningThresholds {
  /** Wall must be at least this many extrusion lines wide. */
  minWallLines: number
  /** Features narrower than this (mm) trigger a warning. */
  minFeatureWidth: number
  /** Narrow pieces smaller than this area (mm2) are ignored (rounding noise). */
  minNarrowArea: number
  /** Heights above this (mm) trigger a warning. */
  maxHeight: number
  /** Tolerance (in lines) when testing if wall is a multiple of the line width. */
  multipleTolerance: number
}

export const DEFAULT_WARNING_THRESHOLDS: WarningThresholds = {
  minWallLines: 2,
  minFeatureWidth: 1,
  minNarrowArea: 0.15,
  maxHeight: 20,
  multipleTolerance: 0.01,
}
