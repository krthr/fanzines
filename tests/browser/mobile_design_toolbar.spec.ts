import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import env from '#start/env'
import { UserFactory } from '#database/factories/user_factory'
import { inspectFanzineArchive } from '#tests/helpers/fanzine_inspect'

test.group('Mobile design toolbar', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('undoes and redoes canvas edits across rotation and review', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 320, height: 568 })
    const undo = page.getByRole('button', { name: 'Undo', exact: true })
    const redo = page.getByRole('button', { name: 'Redo', exact: true })
    const save = page.getByRole('button', { name: 'Save .fanzine', exact: true })
    await page.assertDisabled(undo)
    await page.assertDisabled(redo)
    await page.assertDisabled(save)

    await page.getByRole('button', { name: '+ Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Circle', exact: true }).click()
    await page.assertNotDisabled(save)
    await undo.click()
    await page.assertDisabled(save)
    await page.assertDisabled(undo)
    await page.setViewportSize({ width: 568, height: 320 })
    await redo.click()
    await page.assertNotDisabled(save)
    await page.assertDisabled(redo)
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.assertVisible(page.getByTestId('sheet-preview'))
    await page.getByRole('button', { name: 'Back to editing', exact: true }).click()
    await undo.click()
    await page.getByRole('button', { name: 'Write a title', exact: true }).click()
    await page.assertDisabled(redo)
  })

  test('saves a restored photo in the guest download', async ({ visit, route, assert }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: '+ Photo', exact: true }).click(),
    ])
    await chooser.setFiles(app.makePath('tests/fixtures/blue-600x300.png'))
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Save .fanzine', exact: true }).click(),
    ])
    const archive = inspectFanzineArchive(await download.path())
    assert.lengthOf(archive.assetPaths, 1)
    assert.isTrue(archive.allHashesValid)
  })

  test('uses the title from More options for the downloaded file', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 320, height: 568 })
    await page.getByRole('button', { name: 'Write a title', exact: true }).click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('Cover')
    await page.getByRole('button', { name: 'More options', exact: true }).click()
    await page.getByRole('menuitem', { name: /Rename fanzine/ }).click()
    await page.getByLabel('Fanzine title', { exact: true }).fill('First issue')
    await page.getByRole('button', { name: 'Save name', exact: true }).click()
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Save .fanzine', exact: true }).click(),
    ])
    assert.equal(download.suggestedFilename(), 'first-issue.fanzine')
  })

  test('switches editor language from the landscape overflow menu', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 568, height: 320 })
    await page.getByRole('button', { name: 'More options', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Français', exact: true }).click()
    await page.assertPath(route('localized.editor', { locale: 'fr' }))
    await page.assertVisible(page.getByRole('button', { name: 'Rétablir', exact: true }))
  })

  test('saves a signed-in design to a new cloud draft', async ({
    visit,
    route,
    browserContext,
    cleanup,
  }) => {
    drive.fake('fs')
    cleanup(() => drive.restore('fs'))
    // WebKit rejects the default test cookie domain when it includes the port.
    await browserContext.initiateSession({ domain: env.get('HOST') })
    await browserContext.loginAs(await UserFactory.create())
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Write a title', exact: true }).click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('Mobile issue')
    await page.getByRole('button', { name: 'Save to cloud', exact: true }).click()
    await page.assertPathMatches(/^\/en\/zines\/\d+\/edit$/)
    await page.assertVisible(page.getByRole('button', { name: 'Save now', exact: true }))
  })
})
