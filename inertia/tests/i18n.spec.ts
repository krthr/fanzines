import { readFileSync } from 'node:fs'
import { test } from '@japa/runner'
import { formatI18nMessage } from '../i18n/index.js'
import { listLocaleCodes, loadFlattenedLocale } from './helpers.js'

test.group('formatI18nMessage', () => {
  test('keeps every locale catalog aligned with the default locale keys', ({ assert }) => {
    const defaultKeys = Object.keys(loadFlattenedLocale('es')).sort()

    for (const code of listLocaleCodes()) {
      const keys = Object.keys(loadFlattenedLocale(code)).sort()
      assert.deepEqual(keys, defaultKeys, `${code}: locale keys differ from es`)
    }
  })

  test('formats static and interpolated messages across supported locales', ({ assert }) => {
    const es = loadFlattenedLocale('es')
    const en = loadFlattenedLocale('en')
    const fr = loadFlattenedLocale('fr')
    const ptBr = loadFlattenedLocale('pt-br')

    assert.equal(
      formatI18nMessage(es, 'es-CO', 'home.seo.title'),
      'Crea tu fanzine digital online gratis en hoja A4'
    )
    assert.equal(
      formatI18nMessage(en, 'en-US', 'home.seo.title'),
      'Free Online Zine Maker — 8-Page Printable A4 PDF'
    )
    assert.equal(
      formatI18nMessage(fr, 'fr-FR', 'home.seo.title'),
      'Créer un fanzine en ligne gratuit (PDF A4 8 pages)'
    )
    assert.equal(
      formatI18nMessage(ptBr, 'pt-BR', 'home.seo.title'),
      'Criar fanzine online grátis em folha A4 (PDF)'
    )
    assert.equal(
      formatI18nMessage(en, 'en-US', 'editor.topbar.progress', { filled: 3, total: 8 }),
      '3 of 8 pages'
    )
    assert.equal(
      formatI18nMessage(fr, 'fr-FR', 'editor.topbar.progress', { filled: 3, total: 8 }),
      '3 sur 8 pages'
    )
    assert.equal(
      formatI18nMessage(ptBr, 'pt-BR', 'editor.topbar.progress', { filled: 3, total: 8 }),
      '3 de 8 páginas'
    )
    assert.equal(formatI18nMessage(en, 'en-US', 'missing.key'), 'missing.key')
  })

  test('formats ICU plural messages for singular and plural counts across locales', ({
    assert,
  }) => {
    const es = loadFlattenedLocale('es')
    const en = loadFlattenedLocale('en')
    const fr = loadFlattenedLocale('fr')
    const ptBr = loadFlattenedLocale('pt-br')

    assert.equal(formatI18nMessage(en, 'en-US', 'editor.drop.title', 1), 'Drop the photo')
    assert.equal(formatI18nMessage(en, 'en-US', 'editor.drop.title', 4), 'Drop the 4 photos')
    assert.equal(formatI18nMessage(es, 'es-CO', 'editor.drop.title', 1), 'Suelta la foto')
    assert.equal(formatI18nMessage(es, 'es-CO', 'editor.drop.title', 4), 'Suelta las 4 fotos')
    assert.equal(formatI18nMessage(fr, 'fr-FR', 'editor.drop.title', 1), 'Déposez la photo')
    assert.equal(formatI18nMessage(fr, 'fr-FR', 'editor.drop.title', 4), 'Déposez les 4 photos')
    assert.equal(formatI18nMessage(ptBr, 'pt-BR', 'editor.drop.title', 1), 'Solte a foto')
    assert.equal(formatI18nMessage(ptBr, 'pt-BR', 'editor.drop.title', 4), 'Solte as 4 fotos')

    assert.equal(formatI18nMessage(en, 'en-US', 'editor.import.skipped', 1), '1 file was skipped')
    assert.equal(formatI18nMessage(en, 'en-US', 'editor.import.skipped', 3), '3 files were skipped')
    assert.equal(formatI18nMessage(es, 'es-CO', 'editor.import.skipped', 1), 'Se omitió 1 archivo')
    assert.equal(
      formatI18nMessage(es, 'es-CO', 'editor.import.skipped', 3),
      'Se omitieron 3 archivos'
    )
    assert.equal(
      formatI18nMessage(fr, 'fr-FR', 'editor.import.skipped', 1),
      '1 fichier a été ignoré'
    )
    assert.equal(
      formatI18nMessage(fr, 'fr-FR', 'editor.import.skipped', 3),
      '3 fichiers ont été ignorés'
    )
    assert.equal(
      formatI18nMessage(ptBr, 'pt-BR', 'editor.import.skipped', 1),
      '1 arquivo foi ignorado'
    )
    assert.equal(
      formatI18nMessage(ptBr, 'pt-BR', 'editor.import.skipped', 3),
      '3 arquivos foram ignorados'
    )
  })

  test('keeps public/llms.txt in sync with localized SEO titles and descriptions', ({ assert }) => {
    const llms = readFileSync(new URL('../../public/llms.txt', import.meta.url), 'utf-8')
    const pages = [
      { path: '', titleKey: 'home.seo.title', descriptionKey: 'home.seo.description' },
      {
        path: '/editor',
        titleKey: 'editorPage.seo.title',
        descriptionKey: 'editorPage.seo.description',
      },
      {
        path: '/templates',
        titleKey: 'templates.seo.title',
        descriptionKey: 'templates.seo.description',
      },
    ] as const

    for (const code of listLocaleCodes()) {
      const messages = loadFlattenedLocale(code)
      const prefix = code === 'es' ? '' : `/${code}`

      for (const page of pages) {
        const url = `https://fanzines.app${prefix}${page.path || (prefix ? '' : '/')}`
        const expected = `- [${messages[page.titleKey]} | Fanzines](${url}): ${messages[page.descriptionKey]}`
        assert.include(
          llms,
          expected,
          `${code} (${page.path || '/'}) out of sync in public/llms.txt`
        )
      }
    }
  })
})
