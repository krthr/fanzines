import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import { useFakeGoogleOAuth } from '#tests/helpers/fake_google_oauth'
import { inspectFanzineArchive } from '#tests/helpers/fanzine_inspect'
import { inspectPdf } from '#tests/helpers/pdf_inspect'
import { inspectZipPngArchive } from '#tests/helpers/zip_inspect'
import { setupPublishedZine } from '#tests/helpers/zine_fixtures'

test.group('Review exports', () => {
  test('downloads {file} from the phone toolbar')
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

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page
          .getByTestId('editor-topbar')
          .getByRole('button', { name: action, exact: true })
          .click(),
      ])
      assert.equal(download.suggestedFilename(), file)
      const path = await download.path()
      assert.isNotNull(path)
      if (file.endsWith('.zip')) {
        assert.equal(inspectZipPngArchive(path!).entryCount, pages)
        return
      }
      assert.equal(inspectPdf(path!).pageCount, pages)
    })

  test('reaches format selection before preview controls on a narrow phone', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'fr' }))
    await page.setViewportSize({ width: 320, height: 640 })
    await page.getByRole('button', { name: 'Vérifier', exact: true }).click()
    await page.getByRole('button', { name: "Retour à l'édition", exact: true }).focus()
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
