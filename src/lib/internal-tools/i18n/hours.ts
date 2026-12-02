import type { Locale } from '../contracts'
import { hoursEnglish, hoursSpanish } from './special-hours'

// Restaurant-hours text only. The public staff schedule shows hours captions,
// and the full internal dictionaries (about 330 KB of English and Spanish)
// would otherwise ship to every staff phone. en.ts and es.ts spread these same
// entries, so the text is identical; a test keeps it that way.
const dictionaries: Record<Locale, Record<string, string>> = { en: hoursEnglish, es: hoursSpanish }

export function translateHours(locale: Locale, key: string, params: Record<string, string | number> = {}): string {
  const dictionary = dictionaries[locale]
  if (!Object.hasOwn(dictionary, key)) return `[${key}]`
  return dictionary[key].replace(/\{(\w+)\}/g, (placeholder, name: string) => Object.hasOwn(params, name) ? String(params[name]) : placeholder)
}
