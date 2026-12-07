import { describe, expect, it } from 'vitest'
import { PRINTER_PROFILES } from '../src/config/printers'
import {
  CUSTOM_ID,
  SETTINGS_KEY,
  defaultSettings,
  loadSettings,
  parseSettings,
  resolvePrinter,
  saveSettings,
} from '../src/ui/settings'
import { detectLanguage } from '../src/i18n/dictionaries'
import { stlFileName } from '../src/ui/download'

function memoryStorage(initial?: string) {
  const data = new Map<string, string>()
  if (initial !== undefined) data.set(SETTINGS_KEY, initial)
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  }
}

describe('settings persistence', () => {
  it('falls back to defaults for garbage', () => {
    expect(parseSettings(null, 'nl')).toEqual(defaultSettings('nl'))
    expect(parseSettings('x', 'nl')).toEqual(defaultSettings('nl'))
    expect(loadSettings(memoryStorage('{not json'), 'nl-NL')).toEqual(defaultSettings('nl'))
    expect(loadSettings(undefined, 'en-US')).toEqual(defaultSettings('en'))
  })

  it('round-trips through storage', () => {
    const s = { ...defaultSettings('nl'), shapeId: 'star', size: 33, lang: 'en' as const }
    const storage = memoryStorage()
    saveSettings(storage, s)
    expect(loadSettings(storage, 'nl')).toEqual(s)
  })

  it('sanitizes invalid and out of range fields', () => {
    const s = parseSettings(
      {
        shapeId: 'nope',
        size: 'big',
        params: { wall: 999, edge: 3, height: NaN },
        printerId: 'ghost',
        materialId: 'wood',
        lang: 'fr',
        savedPrinters: [{ id: PRINTER_PROFILES[0]!.id, name: 'dupe' }, { id: 'user-1', name: 'Mine', bedX: 300 }],
      },
      'nl',
    )
    const d = defaultSettings('nl')
    expect(s.shapeId).toBe(d.shapeId)
    expect(s.size).toBe(d.size)
    expect(s.params.wall).toBe(4)
    expect(s.params.edge).toBeLessThanOrEqual(s.params.wall)
    expect(s.params.height).toBe(d.params.height)
    expect(s.printerId).toBe(d.printerId)
    expect(s.materialId).toBe(d.materialId)
    expect(s.lang).toBe('nl')
    expect(s.savedPrinters.map((p) => p.id)).toEqual(['user-1'])
    expect(s.savedPrinters[0]!.bedX).toBe(300)
  })

  it('resolves printers by id', () => {
    const d = defaultSettings('nl')
    expect(resolvePrinter(d).id).toBe(d.printerId)
    expect(resolvePrinter({ ...d, printerId: CUSTOM_ID }).id).toBe(CUSTOM_ID)
  })
})

describe('language and file names', () => {
  it('detects language', () => {
    expect(detectLanguage('nl-BE')).toBe('nl')
    expect(detectLanguage('en-GB')).toBe('en')
    expect(detectLanguage(undefined)).toBe('nl')
  })

  it('builds STL file names', () => {
    expect(stlFileName('cat', 35.4)).toBe('cat_35.4mm.stl')
    expect(stlFileName(' My shape/1 ', 40.5)).toBe('my-shape-1_40.5mm.stl')
    expect(stlFileName('', 20)).toBe('cutter_20mm.stl')
  })
})
