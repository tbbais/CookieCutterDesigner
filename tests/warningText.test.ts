import { describe, expect, it } from 'vitest'
import type { AnyWarning } from '../src/geometry/warnings'
import { LANGUAGES, dictionaries } from '../src/i18n/dictionaries'
import { warningLevel, warningText } from '../src/ui/warningText'

// Record keyed by code: the compiler fails here when a new warning code is added without a sample.
const samples: Record<AnyWarning['code'], AnyWarning> = {
  wallTooThin: { code: 'wallTooThin', wall: 0.6, minWall: 0.8 },
  wallNotMultiple: { code: 'wallNotMultiple', wall: 1.3, lineWidth: 0.4, suggestions: [1.2, 1.6] },
  featureTooNarrow: { code: 'featureTooNarrow', width: 0.73, threshold: 1 },
  heightTooHigh: { code: 'heightTooHigh', height: 25, threshold: 20 },
  exceedsBed: { code: 'exceedsBed', footprintX: 300, footprintY: 250, bedX: 220, bedY: 220 },
  exceedsBedHeight: { code: 'exceedsBedHeight', height: 300, bedZ: 270 },
  stampBlockGrown: { code: 'stampBlockGrown', requestedWidth: 56, requestedDepth: 56, blockWidth: 66.4, blockDepth: 60 },
  cavityTooShallow: { code: 'cavityTooShallow', depth: 1, minDepth: 2 },
  stampFloorThin: { code: 'stampFloorThin', floor: 1, minFloor: 2 },
  stampNotchThin: { code: 'stampNotchThin', wall: 0.5, minWall: 2 },
  stampExceedsBed: { code: 'stampExceedsBed', blockWidth: 240, blockDepth: 100, bedX: 220, bedY: 220 },
  pusherHandleShrunk: { code: 'pusherHandleShrunk', requested: 12, actual: 7.5 },
  pusherTooSmall: { code: 'pusherTooSmall', inscribedDiameter: 4, minDiameter: 6 },
  pusherSplit: { code: 'pusherSplit', pieces: 3 },
  pusherThin: { code: 'pusherThin', width: 0.5, threshold: 0.8 },
  ribTooThin: { code: 'ribTooThin', ribWidth: 0.4, minWidth: 0.6 },
  ribTooTall: { code: 'ribTooTall', ribHeight: 13.5, maxHeight: 13 },
  combinedExceedsBed: { code: 'combinedExceedsBed', footprintX: 260, footprintY: 90, bedX: 220, bedY: 220 },
  ribsOutside: { code: 'ribsOutside', outside: 2, total: 5 },
}

describe('warning text', () => {
  for (const lang of LANGUAGES) {
    it(`translates every warning code (${lang})`, () => {
      for (const w of Object.values(samples)) {
        const text = warningText(w, lang)
        expect(text.length).toBeGreaterThan(10)
        expect(text).not.toMatch(/[{}]/)
        expect(text).not.toContain('undefined')
      }
    })
  }

  it('includes the numbers and uses a decimal comma in Dutch', () => {
    expect(warningText(samples.wallNotMultiple, 'nl')).toContain('1,2')
    expect(warningText(samples.wallNotMultiple, 'en')).toContain('1.6')
  })

  it('shows narrow features as a hint', () => {
    expect(warningLevel(samples.featureTooNarrow)).toBe('hint')
    expect(warningLevel(samples.wallTooThin)).toBe('warning')
    expect(warningLevel(samples.stampBlockGrown)).toBe('hint')
    expect(warningLevel(samples.pusherHandleShrunk)).toBe('hint')
    expect(warningLevel(samples.stampFloorThin)).toBe('warning')
  })
})

describe('dictionaries', () => {
  it('have the same keys and no em-dashes', () => {
    expect(Object.keys(dictionaries.en).sort()).toEqual(Object.keys(dictionaries.nl).sort())
    for (const lang of LANGUAGES) {
      for (const text of Object.values(dictionaries[lang])) expect(text).not.toMatch(/[—–]/)
    }
  })
})
