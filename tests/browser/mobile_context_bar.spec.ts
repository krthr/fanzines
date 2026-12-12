import { test } from '@japa/runner'
import { addPhoto } from '#tests/helpers/mobile_design_toolbar'

test.group('Mobile context bar', () => {
  test('edits a tapped text box at the caret and undoes the change in one step', async ({
    browser,
    cleanup,
    route,
  }) => {
    const phone = await browser.newContext({
      baseURL: `http://${process.env.HOST}:${process.env.PORT}`,
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: browser.browserType().name() !== 'firefox',
    })
    cleanup(() => phone.close())
    const page = await phone.visit(route('localized.editor', { locale: 'en' }))
    const canvas = page.getByTestId('active-page')
    const text = page.getByLabel('Edit the zine text', { exact: true })
    const done = page.getByRole('button', { name: 'Done', exact: true })
    const cover = { position: { x: 130, y: 92 } }

    await page.getByRole('button', { name: '+ Text', exact: true }).tap()
    await text.fill('Cover')
    await done.tap()
    await canvas.tap({ position: { x: 40, y: 260 } })
    await page.assertVisible(page.getByRole('button', { name: '+ Text', exact: true }))
    await canvas.tap(cover)
    await page.getByRole('button', { name: 'Edit', exact: true }).tap()
    await page.keyboard.type(' story')
    await page.assertInputValue(text, 'Cover story')
    await done.tap()
    await page.assertNotVisible(text)
    await page.getByRole('button', { name: 'Edit', exact: true }).tap()
    await page.assertInputValue(text, 'Cover story')
    await text.press('Escape')

    await page.getByRole('button', { name: 'Undo', exact: true }).tap()
    await canvas.tap(cover)
    await canvas.tap(cover)
    await page.assertInputValue(text, 'Cover')
  })

  test('cancels a Spanish text edit after rotating a narrow phone', async ({ visit, route }) => {
    const page = await visit(route('editor'))
    await page.setViewportSize({ width: 320, height: 568 })
    const text = page.getByLabel('Editar texto del fanzine', { exact: true })
    const edit = page.getByRole('button', { name: 'Editar', exact: true })
    await page.getByRole('button', { name: '+ Texto', exact: true }).click()
    await text.fill('Portada')
    await page.getByRole('button', { name: 'Listo', exact: true }).click()
    await edit.click()
    await text.fill('Descartar')
    await page.setViewportSize({ width: 568, height: 320 })
    await text.press('Escape')
    await edit.press('Enter')
    await page.assertInputValue(text, 'Portada')
  })

  test('keeps canceled text out of undo history after {action} on Done')
    .with([{ action: 'keyboard focus' }, { action: 'an aborted press' }])
    .run(async ({ visit, route, browser }, { action }) => {
      const page = await visit(route('localized.editor', { locale: 'en' }))
      await page.setViewportSize({ width: 390, height: 844 })
      const text = page.getByLabel('Edit the zine text', { exact: true })
      const done = page.getByRole('button', { name: 'Done', exact: true })
      await page.getByRole('button', { name: '+ Text', exact: true }).click()
      await text.fill('Cover')
      await done.click()
      await page.getByRole('button', { name: 'Edit', exact: true }).click()
      await text.fill('Discard me')

      if (action === 'keyboard focus') {
        // Option-Tab includes buttons in sequential navigation on macOS WebKit.
        const macWebKit = process.platform === 'darwin' && browser.browserType().name() === 'webkit'
        await text.press(macWebKit ? 'Alt+Tab' : 'Tab')
        await page.assertVisible(done.and(page.locator(':focus')))
      } else {
        await done.hover()
        await page.mouse.down()
        await page.mouse.move(0, 0)
        await page.mouse.up()
      }

      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await page.getByTestId('active-page').dblclick({ position: { x: 130, y: 92 } })
      await page.assertInputValue(text, 'Type here')
    })

  test('keeps shape ordering in Settings on a compact landscape phone', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 568, height: 320 })
    await page.getByRole('button', { name: '+ Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Circle', exact: true }).click()
    await page.assertNotExists(page.getByRole('button', { name: 'Edit', exact: true }))
    await page.assertNotExists(page.getByRole('button', { name: 'Forward', exact: true }))
    await page.assertNotExists(page.getByRole('button', { name: 'Backward', exact: true }))
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
    await page.assertVisible(dialog.getByRole('button', { name: 'Forward', exact: true }))
    await page.assertVisible(dialog.getByRole('button', { name: 'Backward', exact: true }))
  })

  test('keeps photo fitting actions available without a text edit action', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 320, height: 568 })
    await addPhoto(page)
    await page.getByRole('button', { name: 'Fill', exact: true }).click()
    await page.assertVisible(page.getByText('210 × 105 mm', { exact: true }))
    await page.getByRole('button', { name: 'Fit', exact: true }).click()
    await page.assertVisible(page.getByText('74 × 37 mm', { exact: true }))
    await page.assertNotExists(page.getByRole('button', { name: 'Edit', exact: true }))
  })
})
