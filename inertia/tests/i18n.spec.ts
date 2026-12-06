import { test } from '@japa/runner'
import { formatI18nMessage } from '../i18n/index.js'
import { loadFlattenedLocale } from './helpers.js'

test.group('formatI18nMessage', () => {
  test('formats static and interpolated messages for es and en', ({ assert }) => {
    const es = loadFlattenedLocale('es')
    const en = loadFlattenedLocale('en')

    assert.equal(formatI18nMessage(es, 'es', 'home.seo.title'), 'Crea y exporta un fanzine A4')
    assert.equal(formatI18nMessage(en, 'en', 'home.seo.title'), 'Make and print an A4 zine')
    assert.equal(
      formatI18nMessage(en, 'en', 'editor.topbar.progress', { filled: 3, total: 8 }),
      '3 of 8 pages'
    )
    assert.equal(formatI18nMessage(en, 'en', 'missing.key'), 'missing.key')
  })

  test('formats ICU plural messages identically for singular and plural counts', ({ assert }) => {
    const es = loadFlattenedLocale('es')
    const en = loadFlattenedLocale('en')

    assert.equal(formatI18nMessage(en, 'en', 'editor.drop.title', 1), 'Drop the photo')
    assert.equal(formatI18nMessage(en, 'en', 'editor.drop.title', 4), 'Drop the 4 photos')
    assert.equal(formatI18nMessage(es, 'es', 'editor.drop.title', 1), 'Suelta la foto')
    assert.equal(formatI18nMessage(es, 'es', 'editor.drop.title', 4), 'Suelta las 4 fotos')
    assert.equal(formatI18nMessage(en, 'en', 'editor.import.skipped', 1), '1 file was skipped')
    assert.equal(formatI18nMessage(en, 'en', 'editor.import.skipped', 3), '3 files were skipped')
    assert.equal(formatI18nMessage(es, 'es', 'editor.import.skipped', 1), 'Se omitió 1 archivo')
    assert.equal(formatI18nMessage(es, 'es', 'editor.import.skipped', 3), 'Se omitieron 3 archivos')
  })
})
