import { test } from '@japa/runner'
import {
  failNextCanvasEncoding,
  fullyInView,
  openFailedBlankDownload,
} from '#tests/helpers/export_failures'

test.group('Export failures', () => {
  test('retries a blocked PDF download by keyboard without scrolling at {width}px')
    .with([
      { width: 390, height: 844, addText: '+ Text' },
      { width: 1280, height: 720, addText: 'Text' },
    ])
    .run(async ({ visit, route, assert, browserContext }, { width, height, addText }) => {
      await browserContext.route('**/sw.js*', (request) => request.abort())
      const page = await visit(route('localized.editor', { locale: 'en' }))
      await page.setViewportSize({ width, height })
      await page.getByRole('button', { name: addText, exact: true }).first().click()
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
      await page.assertVisible(
        page.getByRole('dialog', { name: 'Your zine is ready', exact: true })
      )
      await page.assertNotExists(alert)
    })

  test('asks for blank confirmation again on retry', async (ctx) => {
    const { page, alert, warning, retry } = await openFailedBlankDownload(ctx)
    await page.assertNotExists(page.getByText('Blank file downloaded', { exact: true }))
    await retry.click()
    await page.assertVisible(warning)
    await page.assertNotExists(alert)
    await page.assertVisible(
      warning.getByRole('button', { name: 'Download digital PDF', exact: true })
    )
  })

  test('moves a single failure to the toolbar across the desktop breakpoint', async (ctx) => {
    const { page, alert, retry } = await openFailedBlankDownload(ctx)
    ctx.assert.isTrue(await fullyInView(alert))
    ctx.assert.isTrue(await fullyInView(retry))
    await page.setViewportSize({ width: 1023, height: 768 })
    await page.assertVisible(
      page.getByTestId('editor-topbar').getByRole('button', { name: 'Retry download', exact: true })
    )
    await page.assertElementsCount(alert, 1)
    ctx.assert.isTrue(await fullyInView(alert))
  })

  test('clears a failed download when changing formats', async (ctx) => {
    const { page, alert } = await openFailedBlankDownload(ctx)
    await page.getByRole('radio', { name: 'Social carousel (ZIP)', exact: true }).check()
    await page.assertNotExists(alert)
    await page.assertVisible(
      page.getByRole('button', { name: 'Download ZIP (5 PNG)', exact: true })
    )
  })

  test('ignores a late {result} after editing and reopening review')
    .with([{ result: 'failure' }, { result: 'success' }])
    .run(async ({ visit, route, browserContext }, { result }) => {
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
        if (result === 'failure') return request.abort('connectionfailed')
        await request.continue()
      })
      const download = page.getByRole('button', { name: 'Download A4 PDF', exact: true })
      await Promise.all([page.waitForRequest('**/jspdf.js*'), download.click()])
      await page.getByRole('button', { name: 'Back to editing', exact: true }).click()
      await page.getByRole('button', { name: '+ Text', exact: true }).click()
      await page.getByLabel('Edit the zine text', { exact: true }).fill('Later edit')
      await review.click()
      await page.assertDisabled(download)
      const file = result === 'success' ? page.waitForEvent('download') : undefined
      resume.resolve()
      await file
      await page.assertNotDisabled(download)
      await page.assertNotExists(page.getByRole('alert'))
      await page.assertNotExists(page.getByRole('dialog'))
    })

  test('clears the failed re-download when the print dialog closes', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: '+ Text', exact: true }).click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('Cover')
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    const download = page.getByRole('button', { name: 'Download A4 PDF', exact: true })
    await Promise.all([page.waitForEvent('download'), download.click()])
    const dialog = page.getByRole('dialog')
    await page.assertVisible(dialog)
    await failNextCanvasEncoding(page)
    await dialog.getByRole('button', { name: 'Download again', exact: true }).click()
    await page.assertVisible(dialog.getByRole('alert'))
    await page.keyboard.press('Escape')
    await page.assertNotExists(dialog)
    await page.assertNotExists(page.getByRole('alert'))
    await page.assertVisible(download)
  })

  test('retries a failed {format} re-download from the dialog by keyboard')
    .with([
      {
        width: 390,
        height: 844,
        format: 'Social carousel (ZIP)',
        action: 'Download ZIP (5 PNG)',
        ready: 'Your carousel ZIP is ready',
        file: 'carousel ZIP',
        sticker: 'ZIP downloaded',
        heading: 'Ready to post & share.',
        filename: 'fanzine-carousel.zip',
      },
      {
        width: 1280,
        height: 720,
        format: 'Digital PDF',
        action: 'Download digital PDF',
        ready: 'Your digital PDF is ready',
        file: 'PDF',
        sticker: 'Digital PDF downloaded',
        heading: 'Ready to read & share.',
        filename: 'fanzine-digital.pdf',
      },
    ])
    .run(
      async (
        { visit, route, assert },
        { width, height, format, action, ready, file, sticker, heading, filename }
      ) => {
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

        const successBadge = dialog.getByText(sticker, { exact: true })
        const successTitle = dialog.getByRole('heading', { name: heading, exact: true })
        await page.assertVisible(successBadge)
        await page.assertVisible(successTitle)

        await failNextCanvasEncoding(page)
        await dialog.getByRole('button', { name: 'Download again', exact: true }).press('Enter')
        const alert = dialog.getByRole('alert')
        await page.assertText(
          alert,
          `Couldn’t create the ${file}. Try again or choose another format.`
        )
        await page.assertElementsCount(page.getByRole('alert'), 1)
        await page.assertNotExists(page.getByRole('dialog', { name: ready, exact: true }))
        await page.assertNotExists(successBadge)
        await page.assertNotExists(successTitle)
        assert.isTrue(await fullyInView(alert))
        assert.isTrue(
          await fullyInView(dialog.getByRole('button', { name: 'Retry download', exact: true }))
        )
        assert.deepEqual(downloads, [filename])
        await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')])
        await page.assertVisible(successBadge)
        await page.assertNotExists(page.getByRole('alert'))
        assert.deepEqual(downloads, [filename, filename])
      }
    )
})
