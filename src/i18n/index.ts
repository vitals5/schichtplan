import type {
  AppLanguage,
  LanguagePreference,
  PresenceStatus,
  ShiftProfileCategory,
} from '../types'
import { de, type TranslationKey } from './de'
import { en } from './en'

export type { TranslationKey }

const DICTS: Record<AppLanguage, Record<TranslationKey, string>> = { de, en }

let activeRuntimeLanguage: AppLanguage = 'de'

/** Sets the module-level runtime language used by non-React services. */
export function setActiveRuntimeLanguage(lang: AppLanguage): void {
  activeRuntimeLanguage = lang
}

/** Returns the active runtime language for non-React services. */
export function getActiveRuntimeLanguage(): AppLanguage {
  return activeRuntimeLanguage
}

function normalizeLangTag(tag?: string | null): AppLanguage | null {
  if (!tag || typeof tag !== 'string') return null
  const lower = tag.trim().toLowerCase()
  if (lower.startsWith('de')) return 'de'
  if (lower.startsWith('en')) return 'en'
  return null
}

/**
 * Resolves the effective app language from user preference, Home Assistant language,
 * and browser language. Defaults to `'en'` when no German tag is detected.
 */
export function resolveAppLanguage(
  pref: LanguagePreference,
  haLanguage?: string | null,
  browserLanguage?: string | null,
): AppLanguage {
  if (pref === 'de' || pref === 'en') return pref
  return normalizeLangTag(haLanguage) ?? normalizeLangTag(browserLanguage) ?? 'en'
}

/** Translates a typed key for the specified language with optional `{param}` interpolation. */
export function translate(
  lang: AppLanguage,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const template = DICTS[lang][key] ?? DICTS.en[key] ?? DICTS.de[key] ?? key
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const val = params[name]
    return val !== undefined ? String(val) : match
  })
}

/** Returns the BCP 47 locale tag for `Intl` date/number formatting. */
export function getLocaleTag(lang: AppLanguage): string {
  return lang === 'de' ? 'de-DE' : 'en-GB'
}

/** Returns the localized display label for a Home Assistant presence enum value. */
export function getPresenceStatusLabel(
  status: PresenceStatus,
  lang: AppLanguage,
): string {
  switch (status) {
    case 'Anwesend':
      return translate(lang, 'presence.status.Anwesend')
    case 'Abwesend':
      return translate(lang, 'presence.status.Abwesend')
    case 'Rueckkehr_bald':
      return translate(lang, 'presence.status.Rueckkehr_bald')
    case 'Urlaub_abwesend':
      return translate(lang, 'presence.status.Urlaub_abwesend')
    default:
      return status
  }
}

/** Returns the localized display label for a shift profile category. */
export function getProfileCategoryLabel(
  category: ShiftProfileCategory,
  lang: AppLanguage,
  full = false,
): string {
  if (category === 'comp_time' && full) {
    return translate(lang, 'category.comp_time_full')
  }
  return translate(lang, `category.${category}` as TranslationKey)
}
