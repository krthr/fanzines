export const DEFAULT_LOCALE = 'es' as const

export type AppLocale = 'es' | 'en' | 'fr' | 'pt-br'

export type LocaleMeta = {
  code: AppLocale
  language: string
  baseLanguage: string
  name: string
  shortName: string
  isDefault: boolean
  imageVariant: 'es' | 'en'
}

export const LOCALES: readonly LocaleMeta[] = [
  {
    code: 'es',
    language: 'es-CO',
    baseLanguage: 'es',
    name: 'Español',
    shortName: 'ES',
    isDefault: true,
    imageVariant: 'es',
  },
  {
    code: 'en',
    language: 'en-US',
    baseLanguage: 'en',
    name: 'English',
    shortName: 'EN',
    isDefault: false,
    imageVariant: 'en',
  },
  {
    code: 'fr',
    language: 'fr-FR',
    baseLanguage: 'fr',
    name: 'Français',
    shortName: 'FR',
    isDefault: false,
    imageVariant: 'en',
  },
  {
    code: 'pt-br',
    language: 'pt-BR',
    baseLanguage: 'pt',
    name: 'Português (Brasil)',
    shortName: 'PT',
    isDefault: false,
    imageVariant: 'en',
  },
] as const

export const LOCALE_BY_CODE: Record<AppLocale, LocaleMeta> = Object.fromEntries(
  LOCALES.map((item) => [item.code, item])
) as Record<AppLocale, LocaleMeta>

export const PREFIXED_LOCALES: readonly AppLocale[] = LOCALES.filter((item) => !item.isDefault).map(
  (item) => item.code
)

export const LOCALE_MATCHER = new RegExp(`^(${PREFIXED_LOCALES.join('|')})$`)
