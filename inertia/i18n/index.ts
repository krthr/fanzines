import { createI18n } from 'vue-i18n'
import enUS from '~/i18n/locales/en-US.json'
import esCO from '~/i18n/locales/es-CO.json'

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

export function createAppI18n(locale: AppLocale = 'es') {
  return createI18n({
    legacy: false,
    locale,
    fallbackLocale: 'es',
    messages: {
      es: esCO,
      en: enUS,
    },
  })
}
