import { test } from '@japa/runner'
import { discardLocalDraft } from '#tests/helpers/draft_backup'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import { useFakeGoogleOAuth } from '#tests/helpers/fake_google_oauth'
import {
  createMinimalFanzineArchiveBytes,
  inspectFanzineArchive,
} from '#tests/helpers/fanzine_inspect'
import {
  DIGITAL_LANDSCAPE_WIDTH_PT,
  DIGITAL_PAGE_HEIGHT_PT,
  inspectPdf,
} from '#tests/helpers/pdf_inspect'
import { inspectZipPngArchive } from '#tests/helpers/zip_inspect'
import { setupPublishedZine } from '#tests/helpers/zine_fixtures'

test.group('Review exports', () => {
  test('confirms a blank {file} from the phone toolbar')
    .with([
      { format: 'Print & fold (A4)', action: 'Download A4 PDF', file: 'fanzine-a4.pdf', pages: 1 },
      {
        format: 'Digital PDF',
        action: 'Download digital PDF',
        file: 'fanzine-digital.pdf',
        pages: 8,
      },
      {
        format: 'Social carousel (ZIP)',
        action: 'Download ZIP (5 PNG)',
        file: 'fanzine-carousel.zip',
        pages: 5,
      },
    ])
    .run(async ({ visit, route, assert }, { format, action, file, pages }) => {
      const page = await visit(route('localized.editor', { locale: 'en' }))
      await page.setViewportSize({ width: 320, height: 640 })
      await page.getByRole('button', { name: 'Review', exact: true }).click()
      await page.getByRole('radio', { name: format, exact: true }).check()

      await page
        .getByTestId('editor-topbar')
        .getByRole('button', { name: action, exact: true })
        .click()
      const warning = page.getByRole('dialog', { name: 'Download a blank file?', exact: true })
      await page.assertVisible(warning)
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        warning.getByRole('button', { name: action, exact: true }).press('Enter'),
      ])
      await page.assertVisible(page.getByText('Blank file downloaded', { exact: true }))
      await page.assertNotExists(page.getByRole('dialog'))
      assert.equal(download.suggestedFilename(), file)
      const path = await download.path()
      assert.isNotNull(path)
      if (file.endsWith('.zip')) {
        assert.equal(inspectZipPngArchive(path!).entryCount, pages)
        return
      }
      const pdf = inspectPdf(path!)
      assert.equal(pdf.pageCount, pages)
      assert.equal(pdf.pages[0].orientation, pages === 1 ? 'landscape' : 'portrait')
      if (pages !== 1) return
      assert.closeTo(pdf.pages[0].widthPt, DIGITAL_LANDSCAPE_WIDTH_PT, 0.5)
      assert.closeTo(pdf.pages[0].heightPt, DIGITAL_PAGE_HEIGHT_PT, 0.5)
    })

  test('downloads one A4 sheet from a folded preview after switching formats', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: '+ Text', exact: true }).click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('Cover')
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('radio', { name: 'Digital PDF', exact: true }).check()
    await page.getByRole('radio', { name: 'Print & fold (A4)', exact: true }).check()
    await page.assertVisible(page.getByTestId('sheet-preview'))
    await page.getByRole('button', { name: 'After folding', exact: true }).click()
    await page.assertVisible(page.getByTestId('reader-preview'))

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download A4 PDF', exact: true }).click(),
    ])
    assert.equal(download.suggestedFilename(), 'fanzine-a4.pdf')
    const pdf = inspectPdf((await download.path())!)
    assert.equal(pdf.pageCount, 1)
    assert.equal(pdf.pages[0].orientation, 'landscape')
    assert.closeTo(pdf.pages[0].widthPt, DIGITAL_LANDSCAPE_WIDTH_PT, 0.5)
    assert.closeTo(pdf.pages[0].heightPt, DIGITAL_PAGE_HEIGHT_PT, 0.5)
    await page.assertVisible(page.getByRole('dialog', { name: 'Your zine is ready', exact: true }))
  })

  test('cancels blank A4 by keyboard and downloads only the confirmed digital spreads', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1024, height: 768 })
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('button', { name: 'After folding', exact: true }).press('Enter')
    const action = page.getByRole('button', { name: 'Download A4 PDF', exact: true })
    const warning = page.getByRole('dialog', { name: 'Download a blank file?', exact: true })
    const downloads: string[] = []
    page.on('download', (file) => downloads.push(file.suggestedFilename()))
    await action.press('Enter')
    await page.assertVisible(warning)
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Escape')
    await page.assertNotExists(warning)
    await page.assertVisible(page.getByTestId('reader-page-front-cover'))
    await page.keyboard.press('Enter')
    await warning.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.assertNotExists(warning)
    // Wait through another real export so a delayed download from Cancel cannot go unnoticed.
    await page.getByRole('radio', { name: 'Digital PDF', exact: true }).check()
    await page.getByRole('button', { name: '5 spreads', exact: true }).click()
    const digital = { name: 'Download digital PDF', exact: true }
    await page.getByRole('button', digital).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      warning.getByRole('button', digital).click(),
    ])
    await page.assertVisible(page.getByText('Blank file downloaded', { exact: true }))
    assert.deepEqual(downloads, ['fanzine-digital-spreads.pdf'])
    const pdf = inspectPdf((await download.path())!)
    assert.deepEqual(
      pdf.pages.map((item) => item.orientation),
      ['portrait', 'landscape', 'landscape', 'landscape', 'portrait']
    )
  })

  test('warns when the only imported content is whitespace', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    const archive = createMinimalFanzineArchiveBytes({ title: 'Blank draft', coverText: '   ' })
    await page.getByTestId('fanzine-file-input').setInputFiles({
      name: 'blank.fanzine',
      mimeType: 'application/vnd.fanzines+zip',
      buffer: Buffer.from(archive),
    })
    await page.assertVisible(page.getByText('Opened Blank draft', { exact: true }))
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(page.getByText('0 of 8 pages have content', { exact: true }))
    await page.getByRole('button', { name: 'Download A4 PDF', exact: true }).click()
    await page.assertVisible(
      page.getByRole('dialog', { name: 'Download a blank file?', exact: true })
    )
  })

  test('preserves the reviewed pages if the draft is reset while the PDF library loads', async ({
    visit,
    route,
    assert,
    browserContext,
  }) => {
    // Let the browser intercept the library request even when the offline cache is available.
    await browserContext.route('**/sw.js*', (request) => request.abort())
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.getByRole('button', { name: 'Custom color', exact: true }).click()
    const hex = page.getByLabel('Hex code', { exact: true })
    await hex.fill('#c81e1e')
    await hex.press('Enter')
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('radio', { name: 'Digital PDF', exact: true }).check()

    const resume = Promise.withResolvers<void>()
    await page.route(
      '**/jspdf.js*',
      async (request) => {
        await resume.promise
        await request.continue()
      },
      { times: 1 }
    )
    await Promise.all([
      page.waitForRequest('**/jspdf.js*'),
      page.getByRole('button', { name: 'Download digital PDF', exact: true }).click(),
    ])
    await page.assertNotExists(page.getByRole('button', { name: 'Reset zine', exact: true }))
    await page.getByRole('button', { name: 'Back to editing', exact: true }).click()
    await discardLocalDraft(page)
    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
    const downloaded = page.waitForEvent('download')
    resume.resolve()
    const download = await downloaded
    const pdf = inspectPdf((await download.path())!)
    assert.equal(pdf.pages[0].images[0].centerHex, '#c81e1e')
    await page.assertNotExists(page.getByRole('dialog'))
  })

  test('navigates all eight digital pages by keyboard and stops at both covers', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 320, height: 640 })
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('radio', { name: 'Digital PDF', exact: true }).check()
    const reader = page.getByTestId('reader-preview')
    await page.assertDisabled(reader.getByRole('button', { name: 'Previous page', exact: true }))
    await reader.getByRole('button', { name: 'Front cover', exact: true }).focus()
    for (const id of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'back-cover']) {
      await page.keyboard.press('ArrowRight')
      await page.assertVisible(page.getByTestId(`reader-page-${id}`))
    }
    await page.assertDisabled(reader.getByRole('button', { name: 'Next page', exact: true }))
    await page.keyboard.press('ArrowLeft')
    await page.assertVisible(page.getByTestId('reader-page-p6'))
  })

  test('keeps the selected page when switching digital layouts and opens it for editing', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1023, height: 768 })
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('button', { name: 'After folding', exact: true }).click()
    await page.getByRole('radio', { name: 'Digital PDF', exact: true }).check()
    await page.assertNotExists(page.getByTestId('page-tile-front-cover'))
    const reader = page.getByTestId('reader-preview')
    await reader.getByRole('button', { name: 'Page 2', exact: true }).click()
    await page.assertVisible(page.getByTestId('reader-page-p2'))
    await page.assertNotExists(page.getByTestId('reader-page-p1'))
    await page.getByRole('button', { name: '5 spreads', exact: true }).click()
    await page.assertVisible(page.getByTestId('reader-page-p1'))
    await page.assertVisible(page.getByTestId('reader-page-p2'))
    await page.getByRole('button', { name: '8 pages', exact: true }).click()
    await page.assertNotExists(page.getByTestId('reader-page-p1'))
    await reader.getByRole('button', { name: 'Edit page 2', exact: true }).click()
    await page.assertVisible(page.getByRole('heading', { name: 'Page 2', exact: true }))
    await page.assertVisible(page.getByTestId('page-tile-p2'))
  })

  test('keeps one way back in the mobile review toolbar across the desktop breakpoint', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    const toolbar = page.getByTestId('editor-topbar')
    const steps = page.getByRole('list', { name: 'Steps to export', exact: true })
    const home = toolbar.getByRole('link', { name: 'Fanzines home', exact: true })
    const back = { name: 'Back to editing', exact: true }
    const toolbarBack = toolbar.getByRole('button', back)
    await page.assertVisible(toolbarBack)
    await page.assertElementsCount(page.getByRole('button', back), 1)
    await page.assertNotExists(steps)
    await page.assertNotExists(home)

    await page.setViewportSize({ width: 1024, height: 768 })
    await page.assertVisible(steps)
    await page.assertVisible(home)
    await page.setViewportSize({ width: 1023, height: 768 })
    await page.assertNotExists(steps)
    await page.assertNotExists(home)
    await page.assertVisible(toolbarBack)
    await page.assertElementsCount(page.getByRole('button', back), 1)
    await toolbarBack.click()
    await page.assertVisible(home)
    await page.assertVisible(page.getByRole('button', { name: 'Review', exact: true }))
  })

  test('opens the back cover from the A4 review thumbnails after rotating a phone', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 320, height: 568 })
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('button', { name: 'After folding', exact: true }).click()
    await page.setViewportSize({ width: 568, height: 320 })
    await page.getByRole('button', { name: 'A4 sheet', exact: true }).click()
    const pages = page.getByRole('navigation', { name: 'Zine pages', exact: true })
    await pages.getByRole('button', { name: 'Back cover', exact: true }).click()
    await page.assertVisible(page.getByRole('heading', { name: 'Back cover', exact: true }))
  })

  test('reaches format selection before preview controls on a narrow phone', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'fr' }))
    await page.setViewportSize({ width: 320, height: 640 })
    await page.getByRole('button', { name: 'Vérifier', exact: true }).click()
    await page.getByRole('button', { name: 'Télécharger le PDF A4', exact: true }).focus()
    // WebKit on macOS uses Option-Tab to include non-text controls in keyboard navigation.
    const needsOption =
      process.platform === 'darwin' && page.context().browser()?.browserType().name() === 'webkit'
    await page.keyboard.press(needsOption ? 'Alt+Tab' : 'Tab')
    await page.keyboard.press('ArrowRight')
    await page.assertVisible(
      page.getByRole('button', { name: 'Télécharger le PDF numérique', exact: true })
    )
    await page.keyboard.press('ArrowRight')
    await page.assertVisible(
      page.getByRole('button', { name: 'Télécharger le ZIP (5 PNG)', exact: true })
    )
  })

  test('shows only the options for the selected download on a phone', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 360, height: 740 })
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    const print = page.getByRole('switch', { name: 'Cut and fold guides', exact: true })
    const digital = page.getByRole('group', { name: 'Digital PDF layout', exact: true })
    const social = page.getByRole('group', { name: 'Slide ratio', exact: true })
    await page.assertVisible(print)
    await page.assertNotExists(digital)
    await page.assertNotExists(social)

    await page.getByRole('radio', { name: 'Digital PDF', exact: true }).check()
    await page.assertVisible(digital)
    await page.assertNotExists(print)
    await page.assertNotExists(social)

    await page.getByRole('radio', { name: 'Social carousel (ZIP)', exact: true }).check()
    await page.assertVisible(social)
    await page.assertNotExists(print)
    await page.assertNotExists(digital)
  })

  test('saves an editable backup from mobile review with a different export selected', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(`${route('localized.editor', { locale: 'en' })}?template=collage-punk`)
    await page.setViewportSize({ width: 360, height: 740 })
    await page.assertVisible(page.getByText('Starter applied: Collage punk', { exact: true }))
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('radio', { name: 'Digital PDF', exact: true }).check()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Save editable .fanzine', exact: true }).click(),
    ])
    assert.equal(download.suggestedFilename(), 'fanzine.fanzine')
    const archive = inspectFanzineArchive((await download.path())!)
    assert.isTrue(archive.allHashesValid)
    assert.isTrue(archive.allCrcsValid)
    assert.lengthOf(archive.document.pages, 8)
    const cover = archive.document.pages.find((item) => item.id === 'front-cover')
    assert.isTrue(
      cover?.elements.some((element) => element.type === 'text' && element.text === 'CUT &\nPASTE')
    )
  })

  test('omits link sharing for an empty guest zine', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(page.getByTestId('review-panel'))
    await page.assertNotExists(page.getByRole('button', { name: /share a link/i }))
  })

  test('returns a guest to link sharing after sign-in from review', async ({ visit, route }) => {
    using fakeDisk = drive.fake('fs')
    void fakeDisk
    useFakeGoogleOAuth()
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.getByRole('button', { name: 'Text', exact: true }).first().click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('Review link')
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('button', { name: 'Sign in to share a link', exact: true }).click()
    await page.assertVisible(
      page
        .getByRole('dialog', { name: 'Share digital fanzine', exact: true })
        .getByRole('button', { name: 'Publish link', exact: true })
    )
  }).setup(() => testUtils.db().truncate())

  test('offers {action} for a published zine in mobile review')
    .with([
      { edited: false, action: 'Share a link', status: 'Unlisted link' },
      { edited: true, action: 'Update link', status: 'Unpublished changes' },
    ])
    .setup(() => testUtils.db().truncate())
    .run(async ({ visit, route, browserContext }, { edited, action, status }) => {
      const { author, zine } = await setupPublishedZine()
      // Start with a server-issued session cookie so WebKit retains the login.
      await browserContext.request.get(route('localized.sessions.create', { locale: 'en' }))
      await browserContext.loginAs(author)
      const editor = route('localized.zines.edit', { locale: 'en', id: zine.id })
      const page = await visit(editor)
      await page.assertPath(editor)
      await page.setViewportSize({ width: 360, height: 740 })
      await page.getByRole('button', { name: 'Review', exact: true }).click()
      if (edited) {
        await page.getByRole('switch', { name: 'Cut and fold guides', exact: true }).click()
      }

      await page.getByRole('button', { name: action, exact: true }).click()
      const dialog = page.getByRole('dialog', { name: 'Share digital fanzine', exact: true })
      await page.assertVisible(dialog.getByText(status, { exact: true }))
    })
})
