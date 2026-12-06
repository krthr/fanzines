import { readFileSync } from 'node:fs'
import type {} from '@japa/assert'

export type LocaleLayouts = {
  categories: Record<string, string>
  names: Record<string, string>
  copy: Record<string, Record<string, string>>
}

export function loadLocaleLayouts() {
  const esCO = JSON.parse(
    readFileSync(new URL('../i18n/locales/es-CO.json', import.meta.url), 'utf-8')
  ) as { editor: { layouts: LocaleLayouts } }

  const enUS = JSON.parse(
    readFileSync(new URL('../i18n/locales/en-US.json', import.meta.url), 'utf-8')
  ) as { editor: { layouts: LocaleLayouts } }

  return [
    { localeName: 'es-CO', localeLayouts: esCO.editor.layouts },
    { localeName: 'en-US', localeLayouts: enUS.editor.layouts },
  ]
}

export function interpolateSampleCopy(message: string) {
  return message
    .replaceAll('{year}', '2026')
    .replaceAll('{month}', 'NOV 2026')
    .replaceAll("{'@'}", '@')
}
