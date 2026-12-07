export interface PrinterProfile {
  id: string
  name: string
  /** Nozzle diameter in mm. */
  nozzleDiameter: number
  /** Typical extrusion line width in mm. */
  lineWidth: number
  /** Build volume in mm. */
  bedX: number
  bedY: number
  bedZ: number
}

export const PRINTER_PROFILES: PrinterProfile[] = [
  { id: 'ender3-s1-pro', name: 'Creality Ender 3 S1 Pro', nozzleDiameter: 0.4, lineWidth: 0.4, bedX: 220, bedY: 220, bedZ: 270 },
  { id: 'prusa-mk4', name: 'Prusa MK4', nozzleDiameter: 0.4, lineWidth: 0.4, bedX: 250, bedY: 210, bedZ: 220 },
  { id: 'bambu-a1', name: 'Bambu Lab A1', nozzleDiameter: 0.4, lineWidth: 0.4, bedX: 256, bedY: 256, bedZ: 256 },
  { id: 'bambu-p1s', name: 'Bambu Lab P1S', nozzleDiameter: 0.4, lineWidth: 0.4, bedX: 256, bedY: 256, bedZ: 256 },
  { id: 'generic-0.4', name: 'Generic 0.4 mm', nozzleDiameter: 0.4, lineWidth: 0.4, bedX: 200, bedY: 200, bedZ: 200 },
  { id: 'generic-0.6', name: 'Generic 0.6 mm', nozzleDiameter: 0.6, lineWidth: 0.6, bedX: 200, bedY: 200, bedZ: 200 },
]

export const DEFAULT_PRINTER_ID = 'ender3-s1-pro'

export function getPrinter(id: string): PrinterProfile {
  const printer = PRINTER_PROFILES.find((p) => p.id === id)
  if (!printer) throw new Error(`Unknown printer profile: ${id}`)
  return printer
}

export interface MaterialProfile {
  id: string
  name: string
  /** Short note about food contact. The UI translates/presents it. */
  foodSafeNote: string
  /** False when the material is generally not recommended for food contact. */
  foodSafe: boolean
}

export const MATERIAL_PROFILES: MaterialProfile[] = [
  { id: 'pla', name: 'PLA', foodSafe: false, foodSafeNote: 'Porous layer lines hold bacteria and PLA softens in warm water. Fine for clay, use sparingly for dough.' },
  { id: 'petg', name: 'PETG', foodSafe: false, foodSafeNote: 'Tougher and more heat resistant than PLA, but layer lines still make it hard to clean. Food safety depends on the filament.' },
  { id: 'tpu', name: 'TPU', foodSafe: false, foodSafeNote: 'Flexible, good for clay. Food safety depends on the filament and layer lines are hard to clean.' },
]

export const DEFAULT_MATERIAL_ID = 'pla'
