import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import { createMinimalFanzineArchiveBytes } from '#tests/helpers/fanzine_inspect'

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
    await page
      .getByTestId('active-page')
      .drop({ files: app.makePath('tests/fixtures/blue-600x300.png') })
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
    await page.getByTestId('page-tile-p1').click()
    await page.assertNotExists(page.getByRole('button', { name: 'Choose photos', exact: true }))
    await page.assertVisible(page.getByRole('button', { name: 'Image', exact: true }))
  })

  test('opens a saved file from the phone intro and returns to editing', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Open .fanzine', exact: true }).click(),
    ])
    await picker.setFiles({
      name: 'issue.fanzine',
      mimeType: 'application/zip',
      buffer: Buffer.from(
        createMinimalFanzineArchiveBytes({ title: 'Issue', coverText: 'My story' })
      ),
    })
    await page.assertVisible(page.getByText('Opened Issue', { exact: true }))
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
