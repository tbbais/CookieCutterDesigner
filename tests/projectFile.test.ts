import { describe, expect, it } from 'vitest'
import {
  CUSTOM_SHAPES_KEY,
  loadCustomShapes,
  parseCustomShape,
  parseProject,
  saveCustomShapes,
  serializeProject,
} from '../src/shapes/projectFile'
import type { CustomShape } from '../src/shapes/customShape'
import { defaultSettings } from '../src/ui/settings'

const shapes: CustomShape[] = [
  { id: 'a', name: 'Mirrored', points: [[0, 5], [4, 0], [0, -5]], mirror: true, cornerRadius: 1.5, source: 'drawn' },
  { id: 'b', name: 'Tri', points: [[0, 0], [10, 0], [5, 8]], mirror: false, cornerRadius: 0, source: 'svg' },
]

function memoryStorage(initial?: string) {
  const data = new Map<string, string>()
  if (initial !== undefined) data.set(CUSTOM_SHAPES_KEY, initial)
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
}

describe('project file', () => {
  it('round-trips settings and custom shapes', () => {
    const settings = { ...defaultSettings('en'), shapeId: 'b', size: 44, cornerRadius: 0.8 }
    const text = serializeProject(settings, shapes)
    expect(JSON.parse(text)).toMatchObject({ format: 'cookie-cutter-designer', version: 1 })
    const r = parseProject(text, 'en')
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.project.customShapes).toEqual(shapes)
      expect(r.project.settings).toEqual(settings)
    }
  })

  it('falls back to a preset when settings reference an unknown shape', () => {
    const text = serializeProject({ ...defaultSettings('en'), shapeId: 'ghost' }, shapes)
    const r = parseProject(text, 'en')
    expect(r.ok && r.project.settings.shapeId).toBe('cat')
  })

  it('sanitizes settings values', () => {
    const raw = JSON.parse(serializeProject(defaultSettings('en'), []))
    raw.settings.params.wall = 99
    raw.settings.cornerRadius = 50
    const r = parseProject(raw, 'en')
    expect(r.ok && r.project.settings.params.wall).toBe(4)
    expect(r.ok && r.project.settings.cornerRadius).toBe(2)
  })

  const base = () => JSON.parse(serializeProject(defaultSettings('en'), shapes))
  const code = (v: unknown) => {
    const r = parseProject(v, 'en')
    return r.ok ? 'ok' : r.error
  }

  it('rejects malformed input with typed errors', () => {
    expect(code('{nope')).toBe('invalidJson')
    expect(code(null)).toBe('notAProject')
    expect(code([])).toBe('notAProject')
    expect(code({ ...base(), format: 'other' })).toBe('notAProject')
    expect(code({ ...base(), version: 2 })).toBe('unsupportedVersion')
    expect(code({ ...base(), settings: 'x' })).toBe('invalidSettings')
    expect(code({ ...base(), customShapes: 'x' })).toBe('invalidShape')
  })

  it('rejects bad custom shapes and reports the index', () => {
    const bad = (mutate: (s: Record<string, unknown>) => void) => {
      const b = base()
      mutate(b.customShapes[1])
      return parseProject(b, 'en')
    }
    for (const m of [
      (s: Record<string, unknown>) => (s.points = [[0, 0], [1, 1]]),
      (s: Record<string, unknown>) => (s.points = [[0, 0], [1, 'x'], [2, 2]]),
      (s: Record<string, unknown>) => (s.points = [[0, 0], [1, null], [2, 2]]),
      (s: Record<string, unknown>) => (s.points = [[0, 0], [1], [2, 2]]),
      (s: Record<string, unknown>) => (s.points = [[0, 0], [1e9, 1], [2, 2]]),
      (s: Record<string, unknown>) => (s.id = ''),
      (s: Record<string, unknown>) => (s.id = 'a'),
    ]) {
      const r = bad(m)
      expect(r.ok).toBe(false)
      if (!r.ok) {
        expect(r.error).toBe('invalidShape')
        expect(r.index).toBe(1)
      }
    }
  })

  it('limits the number of shapes', () => {
    const b = base()
    b.customShapes = Array.from({ length: 51 }, (_, i) => ({ ...shapes[1], id: `s${i}` }))
    expect(code(b)).toBe('tooManyShapes')
  })

  it('parseCustomShape accepts the photo source', () => {
    expect(parseCustomShape({ id: 'p', points: [[0, 0], [1, 0], [0, 1]], source: 'photo' })?.source).toBe('photo')
  })

  it('parseCustomShape clamps radius and unknown source, and ignores prototype pollution keys', () => {
    const s = parseCustomShape({ id: 'x', points: [[0, 0], [1, 0], [0, 1]], cornerRadius: 99, source: 'evil', __proto__: { x: 1 } })
    expect(s).toMatchObject({ cornerRadius: 2, source: 'drawn', mirror: false, name: 'x' })
  })
})

describe('custom shape storage', () => {
  it('round-trips through localStorage', () => {
    const st = memoryStorage()
    saveCustomShapes(st, shapes)
    expect(loadCustomShapes(st)).toEqual(shapes)
  })
  it('falls back to [] for missing, broken or foreign data and drops invalid entries', () => {
    expect(loadCustomShapes(undefined)).toEqual([])
    expect(loadCustomShapes(memoryStorage())).toEqual([])
    expect(loadCustomShapes(memoryStorage('{broken'))).toEqual([])
    expect(loadCustomShapes(memoryStorage('{"version":9,"shapes":[]}'))).toEqual([])
    const mixed = JSON.stringify({ version: 1, shapes: [shapes[0], { id: 'bad' }, shapes[0]] })
    expect(loadCustomShapes(memoryStorage(mixed))).toEqual([shapes[0]])
  })
  it('does not throw when storage fails', () => {
    expect(() => saveCustomShapes({ setItem: () => { throw new Error('full') } }, shapes)).not.toThrow()
    expect(loadCustomShapes({ getItem: () => { throw new Error('blocked') } })).toEqual([])
  })
})
