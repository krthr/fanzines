import { test } from '@japa/runner'
import { fullyInView } from '#tests/helpers/export_visibility'

test.group('Export failures', () => {
  test('retries a blocked PDF download from the phone toolbar without scrolling', async ({
    visit,
    route,
    assert,
    browserContext,
  }) => {
    await browserContext.route('**/sw.js*', (request) => request.abort())
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: '+ Text', exact: true }).click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('Cover')
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.route('**/jspdf.js*', (request) => request.abort('connectionfailed'), { times: 1 })
    await page.getByRole('button', { name: 'Download A4 PDF', exact: true }).press('Enter')
    const alert = page.getByRole('alert')
    await page.assertText(
      alert,
      'The export tools couldn’t load. Check your connection and try again.'
    )
    await page.assertNotExists(page.getByRole('dialog'))
    const retry = page.getByRole('button', { name: 'Retry download', exact: true })
    assert.isTrue(await fullyInView(alert))
    assert.isTrue(await fullyInView(retry))

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.keyboard.press('Enter'),
    ])
    assert.equal(download.suggestedFilename(), 'fanzine-a4.pdf')
    await page.assertVisible(page.getByRole('dialog', { name: 'Your zine is ready', exact: true }))
    await page.assertNotExists(alert)
  })

  test('keeps blank confirmation on retry and clears a PDF failure when changing formats', async ({
    visit,
    route,
    browserContext,
    assert,
  }) => {
    await browserContext.route('**/sw.js*', (request) => request.abort())
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1024, height: 600 })
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('radio', { name: 'Digital PDF', exact: true }).check()
    await page.route('**/jspdf.js*', (request) => request.abort('connectionfailed'), { times: 2 })
    const digital = { name: 'Download digital PDF', exact: true }
    await page.getByRole('button', digital).click()
    const warning = page.getByRole('dialog', { name: 'Download a blank file?', exact: true })
    await warning.getByRole('button', digital).click()
    const alert = page.getByRole('alert')
    await page.assertVisible(alert)
    await page.assertNotExists(page.getByText('Blank file downloaded', { exact: true }))
    const retry = page.getByRole('button', { name: 'Retry download', exact: true })
    assert.isTrue(await fullyInView(alert))
    assert.isTrue(await fullyInView(retry))
    await page.setViewportSize({ width: 1023, height: 768 })
    await page.assertVisible(
      page.getByTestId('editor-topbar').getByRole('button', { name: 'Retry download', exact: true })
    )
    await page.assertElementsCount(alert, 1)
    await retry.click()
    await page.assertVisible(warning)
    await page.assertNotExists(alert)
    await warning.getByRole('button', digital).click()
    await page.assertVisible(alert)
    await page.getByRole('radio', { name: 'Social carousel (ZIP)', exact: true }).check()
    await page.assertNotExists(alert)
    await page.assertVisible(
      page.getByRole('button', { name: 'Download ZIP (5 PNG)', exact: true })
    )
  })

  test('ignores a late failure after leaving and reopening review', async ({
    visit,
    route,
    browserContext,
  }) => {
    await browserContext.route('**/sw.js*', (request) => request.abort())
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 568, height: 320 })
    await page.getByRole('button', { name: '+ Text', exact: true }).click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('Cover')
    const review = page.getByRole('button', { name: 'Review', exact: true })
    await review.click()
    const resume = Promise.withResolvers<void>()
    await page.route('**/jspdf.js*', async (request) => {
      await resume.promise
      await request.abort('connectionfailed')
    })
    const download = page.getByRole('button', { name: 'Download A4 PDF', exact: true })
    await Promise.all([page.waitForRequest('**/jspdf.js*'), download.click()])
    await page.getByRole('button', { name: 'Back to editing', exact: true }).click()
    await review.click()
    await page.assertDisabled(download)
    resume.resolve()
    await page.assertNotDisabled(download)
    await page.assertNotExists(page.getByRole('alert'))
    await page.assertNotExists(page.getByRole('dialog'))
  })

  test('shows a failed {format} re-download only inside the dialog')
    .with([
      {
        width: 390,
        height: 844,
        format: 'Social carousel (ZIP)',
        action: 'Download ZIP (5 PNG)',
        ready: 'Your carousel ZIP is ready',
        file: 'carousel ZIP',
      },
      {
        width: 1280,
        height: 720,
        format: 'Digital PDF',
        action: 'Download digital PDF',
        ready: 'Your digital PDF is ready',
        file: 'PDF',
      },
    ])
    .run(async ({ visit, route, assert }, { width, height, format, action, ready, file }) => {
      const page = await visit(route('localized.editor', { locale: 'en' }))
      await page.setViewportSize({ width, height })
      await page
        .getByRole('button', { name: width < 1024 ? '+ Text' : 'Text', exact: true })
        .first()
        .click()
      await page.getByLabel('Edit the zine text', { exact: true }).fill('Cover')
      await page.getByRole('button', { name: 'Review', exact: true }).click()
      await page.getByRole('radio', { name: format, exact: true }).check()
      const downloads: string[] = []
      page.on('download', (download) => downloads.push(download.suggestedFilename()))
      await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: action, exact: true }).click(),
      ])
      const dialog = page.getByRole('dialog')
      await page.assertVisible(page.getByRole('dialog', { name: ready, exact: true }))

      // Simulate the browser failing to encode a canvas after the first download.
      await page.evaluate(`
        HTMLCanvasElement.prototype.toBlob = (callback) => callback(null)
        HTMLCanvasElement.prototype.toDataURL = () => {
          throw new DOMException('Canvas unavailable', 'InvalidStateError')
        }
      `)
      await dialog.getByRole('button', { name: 'Download again', exact: true }).click()
      const alert = dialog.getByRole('alert')
      await page.assertText(
        alert,
        `Couldn’t create the ${file}. Try again or choose another format.`
      )
      await page.assertElementsCount(page.getByRole('alert'), 1)
      await page.assertNotExists(page.getByRole('dialog', { name: ready, exact: true }))
      assert.isTrue(await fullyInView(alert))
      assert.isTrue(
        await fullyInView(dialog.getByRole('button', { name: 'Retry download', exact: true }))
      )
      await page.keyboard.press('Escape')
      await page.assertNotExists(page.getByRole('alert'))
      await page.assertVisible(page.getByRole('button', { name: action, exact: true }))
      assert.lengthOf(downloads, 1)
    })
})
