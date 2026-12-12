import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { textContrast } from '#tests/helpers/text_contrast'
import { setupPublishedZine } from '#tests/helpers/zine_fixtures'

// flow-allow flow-design-tests: check the numerical accessibility threshold because DOM visibility alone passes with illegible text.
test.group('Text contrast', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('keeps the reader print action readable at {width}px')
    .with([{ width: 390 }, { width: 1440 }])
    .run(async ({ visit, route, assert, browser }, { width }) => {
      const { publication } = await setupPublishedZine({ locale: 'es' })
      const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
      await page.setViewportSize({ width, height: 844 })
      if (width === 390) {
        await page.getByRole('button', { name: 'Imprimir y más', exact: true }).press('Enter')
      }

      const print = page.getByRole('button', { name: 'Imprimir PDF', exact: true })
      const label = print.getByText('Imprimir PDF', { exact: true })
      await page.assertVisible(label)
      assert.isAtLeast(await textContrast(label), 4.5, 'Print')
      await print.hover()
      assert.isAtLeast(await textContrast(label), 4.5, 'Hovered print')
      await page.mouse.move(0, 0)

      const macWebKit = process.platform === 'darwin' && browser.browserType().name() === 'webkit'
      await print.press(macWebKit ? 'Alt+Shift+Tab' : 'Shift+Tab')
      await page.keyboard.press(macWebKit ? 'Alt+Tab' : 'Tab')
      await page.assertVisible(print.and(page.locator(':focus-visible')))
      assert.isAtLeast(await textContrast(label), 4.5, 'Focused print')
    })

  test('keeps blank export actions and warning readable at {width}px')
    .with([{ width: 390 }, { width: 1440 }])
    .run(async ({ visit, route, assert }, { width }) => {
      const page = await visit(route('localized.editor', { locale: 'es' }))
      await page.setViewportSize({ width, height: 844 })
      const review = page.getByRole('button', { name: 'Revisar', exact: true })
      assert.isAtLeast(await textContrast(review), 4.5, 'Review on an empty draft')
      await review.click()
      const download = page.getByRole('button', { name: 'Descargar PDF A4', exact: true })
      await download.hover()
      assert.isAtLeast(await textContrast(download), 4.5, 'Hovered download')
      await download.press('Enter')
      const dialog = page.getByRole('dialog', {
        name: '¿Descargar un archivo en blanco?',
        exact: true,
      })
      const badge = dialog.getByText('Las 8 páginas están vacías', { exact: true })
      await page.assertVisible(badge)
      assert.isAtLeast(await textContrast(badge), 4.5, 'Warning')
    })
})
