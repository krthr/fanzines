import app from '@adonisjs/core/services/app'
import { test } from '@japa/runner'

test.group('Shared controls', () => {
  test('continues {key} navigation from the language button when leaving its menu')
    .with([
      { key: 'Tab', width: 1440, height: 900, destination: 'Log in' },
      { key: 'Shift+Tab', width: 320, height: 568, destination: 'Pro' },
    ])
    .run(async ({ visit, route, browser }, { key, width, height, destination }) => {
      const page = await visit(route('localized.home', { locale: 'en' }))
      await page.setViewportSize({ width, height })
      const header = page.getByRole('banner')
      await header.getByRole('button', { name: 'Language: English', exact: true }).press('Enter')
      await page.assertVisible(page.getByRole('menu'))
      await page.keyboard.press('ArrowDown')
      // macOS WebKit includes links in keyboard navigation with Option-Tab.
      const needsOption = process.platform === 'darwin' && browser.browserType().name() === 'webkit'
      await page.keyboard.press(needsOption ? `Alt+${key}` : key)

      await page.assertNotVisible(page.getByRole('menu'))
      const link = header.getByRole('link', { name: destination, exact: true })
      await page.assertVisible(link.and(page.locator(':focus')))
    })

  test('reaches the last language by keyboard and switches to Brazilian Portuguese', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.home', { locale: 'fr' }))
    await page.setViewportSize({ width: 320, height: 568 })
    await page.getByRole('button', { name: 'Langue: Français', exact: true }).press('Enter')
    await page.assertVisible(page.getByRole('menu'))
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')

    await page.assertPath(route('localized.home', { locale: 'pt-br' }))
  })

  test('moves from the focused shape even when the pointer hovers another option', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 320, height: 568 })
    await page.getByRole('button', { name: '+ Shape', exact: true }).press('Enter')
    await page.getByRole('menuitem', { name: 'Line', exact: true }).hover()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')

    await page.assertVisible(page.getByText('Circle', { exact: true }))
  })

  test('dismisses the image overflow warning by keyboard', async ({ visit, route, assert }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 320, height: 568 })
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: '+ Photo', exact: true }).click(),
    ])
    await chooser.setFiles(Array(9).fill(app.makePath('tests/fixtures/blue-600x300.png')))

    const warning = page.getByRole('status').filter({
      has: page.getByText('Not all the images fit', { exact: true }),
    })
    await warning.getByRole('button', { name: 'Close', exact: true }).press('Enter')
    // Check immediately so automatic dismissal cannot mask a broken close button.
    assert.isFalse(await warning.isVisible())
  })
})
