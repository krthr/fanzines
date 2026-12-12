import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import drive from '@adonisjs/drive/services/main'
import env from '#start/env'
import { UserFactory } from '#database/factories/user_factory'
import { addPhoto, saveFile } from '#tests/helpers/mobile_design_toolbar'
import {
  createMinimalFanzineArchiveBytes,
  inspectFanzineArchive,
} from '#tests/helpers/fanzine_inspect'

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
    await addPhoto(page)
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    const download = await saveFile(page)
    const archive = inspectFanzineArchive(await download.path())
    assert.lengthOf(archive.assetPaths, 1)
    assert.isTrue(archive.allHashesValid)
  })

  test('undoes a continuous opacity drag in one step', async ({ visit, route, assert }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: '+ Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Circle', exact: true }).click()
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const slider = page.getByRole('slider', { name: 'Opacity', exact: false })
    await slider.scrollIntoViewIfNeeded()
    const box = (await slider.boundingBox())!
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + box.width - 8, y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 3, y, { steps: 12 })
    await page.mouse.up()
    assert.isBelow(Number(await slider.inputValue()), 75)
    await page.keyboard.press('Escape')

    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    const download = await saveFile(page)
    const archive = inspectFanzineArchive(await download.path())
    assert.equal(archive.document.pages[0].elements[0].opacity, 1)
  })

  test('retains the photo when the oldest of 31 edits leaves history', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })
    await addPhoto(page)
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const slider = page.getByRole('slider', { name: 'Opacity', exact: false })
    for (let i = 0; i < 30; i++) await slider.press('ArrowLeft')
    await page.assertInputValue(slider, '70')
    await page.keyboard.press('Escape')
    const undo = page.getByRole('button', { name: 'Undo', exact: true })
    for (let i = 0; i < 30; i++) await undo.click()
    await page.assertDisabled(undo)
    const download = await saveFile(page)
    const archive = inspectFanzineArchive(await download.path())
    assert.equal(archive.document.pages[0].elements[0].opacity, 1)
    assert.lengthOf(archive.assetPaths, 1)
    assert.isTrue(archive.allHashesValid)
  })

  test('resets toolbar history on import while the import undo retains the previous photo', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 390, height: 844 })
    await addPhoto(page)
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    const toolbar = page.getByTestId('editor-topbar')
    const undo = toolbar.getByRole('button', { name: 'Undo', exact: true })
    const redo = toolbar.getByRole('button', { name: 'Redo', exact: true })
    await undo.click()
    await page.assertNotDisabled(undo)
    await page.assertNotDisabled(redo)
    await page.getByRole('button', { name: 'More options', exact: true }).click()
    const [file] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('menuitem', { name: 'Open .fanzine…', exact: true }).click(),
    ])
    await file.setFiles({
      name: 'replacement.fanzine',
      mimeType: 'application/zip',
      buffer: Buffer.from(
        createMinimalFanzineArchiveBytes({ title: 'Replacement', coverText: 'New cover' })
      ),
    })
    await page.getByRole('button', { name: 'Open fanzine', exact: true }).click()
    const restore = page.getByRole('status').getByRole('button', { name: 'Undo', exact: true })
    await page.assertVisible(restore)
    await page.assertDisabled(undo)
    await page.assertDisabled(redo)
    await restore.click()
    const download = await saveFile(page)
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
    await page
      .getByRole('menuitem', { name: 'Rename fanzine Untitled fanzine', exact: true })
      .click()
    await page.getByLabel('Fanzine title', { exact: true }).fill('First issue')
    await page.getByRole('button', { name: 'Save name', exact: true }).click()
    const download = await saveFile(page)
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
  }) => {
    // @ts-expect-error The binding is only needed to dispose the fake disk.
    using fakeDisk = drive.fake('fs')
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
    await page.reload()
    await page.getByTestId('active-page').dblclick({ position: { x: 130, y: 92 } })
    await page.assertInputValue(
      page.getByLabel('Edit the zine text', { exact: true }),
      'Mobile issue'
    )
  })
})
