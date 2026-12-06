import { readFileSync } from 'node:fs'
import type {} from '@japa/assert'

export type LocaleLayouts = {
  categories: Record<string, string>
  names: Record<string, string>
  copy: Record<string, Record<string, string>>
}

export function loadLocaleLayouts() {
  const esEditor = JSON.parse(
    readFileSync(new URL('../../resources/lang/es/editor.json', import.meta.url), 'utf-8')
  ) as { layouts: LocaleLayouts }

  const enEditor = JSON.parse(
    readFileSync(new URL('../../resources/lang/en/editor.json', import.meta.url), 'utf-8')
  ) as { layouts: LocaleLayouts }

  return [
    { localeName: 'es', localeLayouts: esEditor.layouts },
    { localeName: 'en', localeLayouts: enEditor.layouts },
  ]
}

export function interpolateSampleCopy(message: string) {
  return message.replaceAll('{year}', '2026').replaceAll('{month}', 'NOV 2026')
}
