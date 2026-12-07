import type { CutterParams, OffsetOptions, PusherParams, RibParams, StampParams } from '../geometry/types'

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

/** Default stamp (press mold) dimensions in mm. */
export const DEFAULT_STAMP_PARAMS: StampParams = {
  blockWidth: 56,
  blockDepth: 56,
  blockHeight: 9,
  cornerRadius: 4,
  minMargin: 10,
  cavityDepth: 4,
  clearance: 0.15,
  draftPerMm: 0.06 / 0.5,
  sliceHeight: 0.5,
  notchRadius: 7,
  ribHeight: 0.4,
}

/** Default pusher dimensions in mm. */
export const DEFAULT_PUSHER_PARAMS: PusherParams = {
  thickness: 2.5,
  gap: 0.4,
  clearance: DEFAULT_CUTTER_PARAMS.clearance,
  handleDiameter: 12,
  handleHeight: 15,
  handleFit: 0.9,
}

/** Ribs stop this far (mm) below the cutting edge, so they imprint a line instead of cutting through. */
export const DEFAULT_RIB_HEADROOM = 3

/** Default detail ribs: 2 lines wide at a 0.4 mm nozzle, `DEFAULT_RIB_HEADROOM` lower than the cutting edge. */
export const DEFAULT_RIB_PARAMS: RibParams = {
  ribWidth: 2 * 0.4,
  ribHeight: DEFAULT_CUTTER_PARAMS.height - DEFAULT_RIB_HEADROOM,
  wallOverlap: 0.5,
  clearance: DEFAULT_CUTTER_PARAMS.clearance,
  endType: 'round',
}

export interface ModeThresholds {
  /** Cavity shallower than this (mm) gives a weak imprint. */
  minCavityDepth: number
  /** Stamp floor (block height - cavity depth) thinner than this (mm) is fragile. */
  minStampFloor: number
  /** Material between a grip notch and the cavity thinner than this (mm) is fragile. */
  minNotchWall: number
  /** A rib must be at least this many extrusion lines wide. */
  minRibLines: number
  /** Pusher parts narrower than this (mm) trigger pusherThin. */
  minPusherFeature: number
  /** Pusher pieces smaller than this area (mm2) are dropped as slivers. */
  minPusherPieceArea: number
  /** Smallest useful pusher handle diameter (mm). */
  minHandleDiameter: number
  /** Ribs may be this much (mm) shorter than the cutter height at most before they cut. */
  minRibHeadroom: number
  /** Stamp ribs stop this far (mm) before the cavity wall so the floor stays a clean annulus. */
  stampRibInset: number
}

export const DEFAULT_MODE_THRESHOLDS: ModeThresholds = {
  minCavityDepth: 2,
  minStampFloor: 2,
  minNotchWall: 2,
  minRibLines: 1.5,
  minPusherFeature: 0.8,
  minPusherPieceArea: 0.25,
  minHandleDiameter: 6,
  minRibHeadroom: 1,
  stampRibInset: 0.05,
}
