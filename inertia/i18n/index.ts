import { IntlMessageFormat } from 'intl-messageformat'

export type AppLocale = 'es' | 'en'

export type LocaleMeta = {
  code: AppLocale
  language: string
  name: string
}

export const LOCALES: readonly LocaleMeta[] = [
  { code: 'es', language: 'es-CO', name: 'Español' },
  { code: 'en', language: 'en-US', name: 'English' },
] as const

export function getLocaleMeta(code: AppLocale): LocaleMeta {
  return LOCALES.find((item) => item.code === code) ?? LOCALES[0]
}

const formatterCache = new Map<string, IntlMessageFormat>()

export type I18nParams = Record<string, string | number | boolean | null | undefined>

export function formatI18nMessage(
  translations: Record<string, string>,
  locale: AppLocale,
  key: string,
  data?: I18nParams | number
): string {
  const raw = translations[key]
  if (raw === undefined) return key

  if (data === undefined && !raw.includes('{')) {
    return raw
  }

  const language = getLocaleMeta(locale).language
  const cacheKey = `${language}\0${raw}`
  let formatter = formatterCache.get(cacheKey)

  if (!formatter) {
    formatter = new IntlMessageFormat(raw, language, undefined, { ignoreTag: true })
    formatterCache.set(cacheKey, formatter)
  }

  const params = typeof data === 'number' ? { count: data } : data
  return String(formatter.format(params ?? {}))
}
