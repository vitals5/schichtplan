import { describe, expect, it } from 'vitest'
import {
  clampNumericValue,
  parseNumericDraft,
  sanitizeNumericDraft,
} from '../utils/numberInput'

describe('numberInput utilities', () => {
  it('returns null when draft is empty or incomplete instead of snapping to fallback/bounds', () => {
    expect(parseNumericDraft('', { min: 0.5, max: 7 })).toBeNull()
    expect(parseNumericDraft('   ', { min: 1, max: 31 })).toBeNull()
    expect(parseNumericDraft('-', { allowNegative: true })).toBeNull()
    expect(parseNumericDraft('.', { allowNegative: false })).toBeNull()
    expect(parseNumericDraft('-.', { allowNegative: true })).toBeNull()
  })

  it('parses German comma decimals and dot decimals identically', () => {
    expect(parseNumericDraft('38,5', { min: 0, max: 84 })).toBe(38.5)
    expect(parseNumericDraft('3,5', { min: 0.5, max: 7 })).toBe(3.5)
    expect(parseNumericDraft('4.5', { min: 0.5, max: 7 })).toBe(4.5)
  })

  it('parses negative values only when allowNegative is enabled', () => {
    expect(parseNumericDraft('-12,5', { allowNegative: true })).toBe(-12.5)
    expect(parseNumericDraft('-12,5', { allowNegative: false })).toBeNull()
  })

  it('handles integer rounding, leading zeros, and min/max clamping cleanly', () => {
    expect(parseNumericDraft('020', { min: 0, max: 84 })).toBe(20)
    expect(parseNumericDraft('54', { min: 0.5, max: 7 })).toBe(7)
    expect(parseNumericDraft('0', { min: 0.5, max: 7 })).toBe(0.5)
    expect(parseNumericDraft('45.6', { min: 0, max: 180, integer: true })).toBe(46)
    expect(clampNumericValue(-0, { min: 0 })).toBe(0)
  })

  it('sanitizes drafts by stripping invalid characters, extra separators, and mid-string minus signs', () => {
    expect(
      sanitizeNumericDraft('3,5,2abc', { allowDecimal: true, allowNegative: false }),
    ).toBe('3,52')
    expect(
      sanitizeNumericDraft('-12-3.4.5', { allowDecimal: true, allowNegative: true }),
    ).toBe('-123.45')
    expect(
      sanitizeNumericDraft('12.5x', { allowDecimal: false, allowNegative: false }),
    ).toBe('125')
  })
})
