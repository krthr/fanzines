import { readFile } from 'node:fs/promises'
import { test } from '@japa/runner'
import { discardLocalDraft } from '#tests/helpers/draft_backup'
import app from '@adonisjs/core/services/app'

test.group('Editor first use', () => {
  test('keeps the phone start options after cancelling the photo picker', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('editor'))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.assertVisible(page.getByRole('heading', { name: 'Crea tu fanzine', exact: true }))
    await page.assertNotVisible(
      page.getByText('También puedes arrastrar fotos aquí.', { exact: true })
    )
    await page.assertNotExists(page.getByRole('button', { name: '+ Foto', exact: true }))
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Elegir fotos', exact: true }).click(),
    ])
    await picker.setFiles([])
    await page.assertVisible(page.getByRole('button', { name: 'Empezar en blanco', exact: true }))
  })

  test('returns to the start options after closing templates in {locale}')
    .with([
      {
        locale: 'fr',
        width: 320,
        height: 568,
        templates: 'Utiliser un modèle',
        close: 'Fermer',
        blank: 'Partir de zéro',
      },
      {
        locale: 'pt-br',
        width: 568,
        height: 320,
        templates: 'Usar modelo',
        close: 'Fechar',
        blank: 'Começar em branco',
      },
    ])
    .run(async ({ visit, route }, { locale, width, height, templates, close, blank }) => {
      const page = await visit(route('localized.editor', { locale }))
      await page.setViewportSize({ width, height })
      await page.getByRole('button', { name: templates, exact: true }).click()
      await page.getByRole('dialog').getByRole('button', { name: close, exact: true }).click()
      const start = page.getByRole('button', { name: blank, exact: true })
      await start.click()
      await page.assertNotExists(start)
    })

  test('keeps the intro dismissed after a paper-only edit until reset', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const blank = page.getByRole('button', { name: 'Start blank', exact: true })
    await page.assertVisible(blank)
    const paper = page.getByRole('radiogroup', { name: 'Page paper texture', exact: true })
    await paper.getByText('Kraft', { exact: true }).click()
    await page.assertNotExists(blank)
    await paper.getByText('Clean', { exact: true }).click()
    await page.assertNotExists(blank)
    await page.getByTestId('editor-file-menu').click()
    await page.assertNotExists(page.getByRole('menuitem', { name: 'New fanzine', exact: true }))
    await page.keyboard.press('Escape')
    await paper.getByText('Kraft', { exact: true }).click()
    await discardLocalDraft(page)
    await page.assertVisible(blank)
  })

  test('starts blank without opening a picker when the paper is pressed at {width}px')
    .with([
      { width: 568, height: 320 },
      { width: 390, height: 844 },
      { width: 1024, height: 768 },
    ])
    .run(async ({ visit, route, assert }, { width, height }) => {
      const page = await visit(route('localized.editor', { locale: 'en' }))
      await page.setViewportSize({ width, height })
      const blank = page.getByRole('button', { name: 'Start blank', exact: true })
      let pickerOpened = false
      page.once('filechooser', () => {
        pickerOpened = true
      })
      await blank.click()
      await page.assertNotExists(blank)
      await page.getByTestId('active-page').click()
      await page
        .getByRole('button', { name: width < 1024 ? '+ Text' : 'Text', exact: true })
        .click()
      await page.assertVisible(page.getByLabel('Edit the zine text', { exact: true }))
      assert.isFalse(pickerOpened)
    })

  test('keeps a desktop drop target and leaves subsequent empty pages clear', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.assertVisible(page.getByText('Drag and drop photos here.', { exact: true }))
    await page.assertNotExists(page.getByRole('button', { name: 'Image', exact: true }))
    await page.assertNotExists(page.getByTestId('inspector-templates-card'))
    await page
      .getByTestId('active-page')
      .drop({ files: app.makePath('tests/fixtures/blue-600x300.png') })
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
    await page.getByTestId('page-tile-p1').click()
    await page.assertNotExists(page.getByRole('button', { name: 'Choose photos', exact: true }))
    await page.assertVisible(page.getByRole('button', { name: 'Image', exact: true }))
  })

  test('opens an empty archive without treating it as a new zine', async ({ visit, route }) => {
    const editor = route('localized.editor', { locale: 'en' })
    const desktop = await visit(editor)
    await desktop.getByTestId('editor-file-menu').click()
    const [download] = await Promise.all([
      desktop.waitForEvent('download'),
      desktop.getByRole('menuitem', { name: 'Save .fanzine', exact: true }).click(),
    ])

    const page = await visit(editor)
    await page.setViewportSize({ width: 390, height: 844 })
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Open .fanzine', exact: true }).click(),
    ])
    await picker.setFiles({
      name: download.suggestedFilename(),
      mimeType: 'application/zip',
      buffer: await readFile(await download.path()),
    })
    await page.assertVisible(page.getByText('Opened fanzine.fanzine', { exact: true }))
    await page.assertNotExists(page.getByRole('button', { name: 'Start blank', exact: true }))
    await page.assertVisible(page.getByRole('button', { name: '+ Photo', exact: true }))
  })

  test('keeps full templates accessible from the phone menu after starting blank', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Start blank', exact: true }).click()
    await page.getByRole('button', { name: 'More options', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Templates', exact: true }).click()
    await page.getByRole('button', { name: 'Start with Mini-comic', exact: true }).click()
    await page.assertVisible(page.getByText('Starter applied: Mini-comic', { exact: true }))
  })
})
