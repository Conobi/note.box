import type { SupportedLocale } from '~/types/settings'

const RTL_LOCALES = new Set<SupportedLocale>(['ar'])

/** Writing direction of a supported language, for the `dir` attribute. */
export function textDirection(locale: SupportedLocale): 'rtl' | 'ltr' {
  return RTL_LOCALES.has(locale) ? 'rtl' : 'ltr'
}
