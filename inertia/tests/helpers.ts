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

export function loadFlattenedLocale(locale: 'es' | 'en'): Record<string, string> {
  const sections = ['app', 'pages', 'home', 'editorPage', 'editor', 'error'] as const
  const result: Record<string, string> = {}

  const flatten = (obj: Record<string, unknown>, prefix: string) => {
    for (const [key, value] of Object.entries(obj)) {
      const nextKey = `${prefix}.${key}`
      if (typeof value === 'string') {
        result[nextKey] = value
      } else if (value && typeof value === 'object') {
        flatten(value as Record<string, unknown>, nextKey)
      }
    }
  }

  for (const section of sections) {
    const raw = JSON.parse(
      readFileSync(
        new URL(`../../resources/lang/${locale}/${section}.json`, import.meta.url),
        'utf-8'
      )
    ) as Record<string, unknown>
    flatten(raw, section)
  }

  return result
}
