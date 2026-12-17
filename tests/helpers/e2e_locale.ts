import { readFileSync } from 'node:fs'

export const locale = process.env.FANZINES_LOCALE || 'en'
if (!['es', 'fr', 'pt-br', 'en'].includes(locale)) throw new Error('Unsupported language')
export const prefix = locale === 'es' ? '' : '/' + locale
export const editor = JSON.parse(readFileSync(`resources/lang/${locale}/editor.json`, 'utf8'))
export const saved = JSON.parse(readFileSync(`resources/lang/${locale}/zines.json`, 'utf8')).local
  .saved
