import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { setupPublishedZine } from '#tests/helpers/zine_fixtures'

test.group('Public reader', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('turns one page at a time at {width}×{height}')
    .with([
      { width: 320, height: 568 },
      { width: 390, height: 844 },
      { width: 568, height: 320 },
      { width: 844, height: 390 },
    ])
    .run(async ({ visit, route }, size) => {
      const { publication } = await setupPublishedZine()
      const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
      await page.setViewportSize(size)
      await page.assertVisible(page.getByText('1 / 8', { exact: true }))
      await page.getByRole('button', { name: 'Next page', exact: true }).click()
      await page.assertVisible(page.getByTestId('reader-page-p1'))
      await page.assertNotExists(page.getByTestId('reader-page-p2'))
      await page.keyboard.press('ArrowRight')
      await page.assertVisible(page.getByTestId('reader-page-p2'))
      await page.assertVisible(page.getByText('3 / 8', { exact: true }))
      await page.getByRole('button', { name: 'Previous page', exact: true }).click()
      await page.assertVisible(page.getByTestId('reader-page-p1'))
    })

  test('preserves the selected page across desktop spreads and phone views', async ({
    visit,
    route,
  }) => {
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.assertVisible(page.getByText('1 / 8', { exact: true }))
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await page.assertVisible(page.getByTestId('reader-page-p2'))
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.assertVisible(page.getByRole('button', { name: 'Next spread', exact: true }))
    await page.assertVisible(page.getByTestId('reader-page-p1'))
    await page.assertVisible(page.getByTestId('reader-page-p2'))
    await page.setViewportSize({ width: 320, height: 568 })
    await page.assertVisible(page.getByText('3 / 8', { exact: true }))
    await page.assertVisible(page.getByTestId('reader-page-p2'))
    await page.assertNotExists(page.getByTestId('reader-page-p1'))
  })

  test('provides keyboard-accessible zoom and reset controls', async ({ visit, route }) => {
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 390, height: 844 })
    const reset = page.getByRole('button', { name: 'Reset zoom', exact: true })
    await page.getByRole('button', { name: 'Zoom in', exact: true }).press('Enter')
    await page.assertTextContains(reset, '150%')
    await reset.press('Enter')
    await page.assertTextContains(reset, '100%')
  })

  test('double tap zooms and turning the page restores the fit', async ({ visit, route }) => {
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 390, height: 844 })
    const reset = page.getByRole('button', { name: 'Reset zoom', exact: true })
    await page.assertVisible(reset)
    await page.getByTestId('reader-page-front-cover').dblclick()
    await page.assertTextContains(reset, '200%')
    await page.getByRole('button', { name: 'Next page', exact: true }).click()
    await page.assertTextContains(reset, '100%')
  })

  test('drags pan the zoomed page and only turn pages at normal zoom', async ({ visit, route }) => {
    const { publication } = await setupPublishedZine()
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 390, height: 844 })
    const cover = page.getByTestId('reader-page-front-cover')
    const drag = { sourcePosition: { x: 265, y: 200 }, targetPosition: { x: 140, y: 200 } }
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click()
    await cover.dragTo(cover, drag)
    await page.assertVisible(page.getByText('1 / 8', { exact: true }))
    await page.getByRole('button', { name: 'Reset zoom', exact: true }).click()
    await cover.dragTo(cover, drag)
    await page.assertVisible(page.getByTestId('reader-page-p1'))
  })

  test('can hide controls, keep reading and restore the actions', async ({ visit, route }) => {
    const { publication } = await setupPublishedZine({ allowDownloadFanzine: true })
    const page = await visit(route('published_zines.show', { publicId: publication.publicId }))
    await page.setViewportSize({ width: 320, height: 568 })
    const menu = page.getByRole('button', { name: 'Print & more', exact: true })
    await page.getByRole('button', { name: 'Hide controls', exact: true }).click()
    await page.assertNotVisible(menu)
    await page.keyboard.press('ArrowRight')
    await page.assertVisible(page.getByTestId('reader-page-p1'))
    await page.getByRole('button', { name: 'Show controls', exact: true }).click()
    await menu.click()
    await page.assertVisible(page.getByRole('button', { name: 'Download .fanzine', exact: true }))
    await page.assertVisible(page.getByRole('button', { name: 'Remix', exact: true }))
    await page.assertVisible(page.getByRole('button', { name: 'How to fold', exact: true }))
    await page.getByRole('button', { name: 'Print PDF', exact: true }).click()
    await page.assertVisible(page.getByRole('dialog', { name: 'Print options', exact: true }))
  })
})
