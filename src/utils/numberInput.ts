export interface SanitizeNumericOptions {
  allowDecimal: boolean
  allowNegative: boolean
}

export interface ClampNumericOptions {
  min?: number
  max?: number
  integer?: boolean
}

export interface ParseNumericOptions extends ClampNumericOptions {
  allowNegative?: boolean
}

export function sanitizeNumericDraft(
  raw: string,
  opts: SanitizeNumericOptions,
): string {
  let result = ''
  let hasMinus = false
  let hasSep = false

  for (const ch of raw) {
    if (ch === '-' && opts.allowNegative && !hasMinus && result.length === 0) {
      result += ch
      hasMinus = true
      continue
    }
    if (ch >= '0' && ch <= '9') {
      result += ch
      continue
    }
    if ((ch === '.' || ch === ',') && opts.allowDecimal && !hasSep) {
      result += ch
      hasSep = true
    }
  }

  return result
}

export function clampNumericValue(
  value: number,
  opts: ClampNumericOptions = {},
): number {
  if (!Number.isFinite(value)) {
    return opts.min ?? 0
  }
  let next = opts.integer ? Math.round(value) : value
  if (typeof opts.min === 'number') {
    next = Math.max(opts.min, next)
  }
  if (typeof opts.max === 'number') {
    next = Math.min(opts.max, next)
  }
  return Object.is(next, -0) ? 0 : next
}

export function parseNumericDraft(
  raw: string,
  opts: ParseNumericOptions = {},
): number | null {
  const normalized = raw.trim().replace(',', '.')
  if (
    normalized === '' ||
    normalized === '-' ||
    normalized === '.' ||
    normalized === '-.'
  ) {
    return null
  }
  if (!opts.allowNegative && normalized.startsWith('-')) {
    return null
  }
  const num = Number(normalized)
  if (!Number.isFinite(num)) {
    return null
  }
  return clampNumericValue(num, opts)
}
