import app from '@adonisjs/core/services/app'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { openFailedDraft } from '#tests/helpers/cloud_editor'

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
    await page
      .getByRole('banner')
      .getByRole('button', { name: 'Langue: Français', exact: true })
      .press('Enter')
    await page.assertVisible(page.getByRole('menu'))
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')

    await page.assertPath(route('localized.home', { locale: 'pt-br' }))
  })

  test('keeps language choices reachable after scrolling past the header', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.home', { locale: 'en' }))
    await page
      .getByRole('banner')
      .getByRole('button', { name: 'Language: English', exact: true })
      .click()
    await page.assertVisible(page.getByRole('menu'))
    await page.getByRole('contentinfo').scrollIntoViewIfNeeded()
    await page.getByRole('menuitem', { name: 'Français', exact: true }).click()
    await page.assertPath(route('localized.home', { locale: 'fr' }))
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

    const circle = page.getByRole('menuitem', { name: 'Circle', exact: true })
    await page.assertVisible(circle.and(page.locator(':focus')))
  })

  test('returns focus to the desktop Shape button after keyboard selection', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    const trigger = page.getByRole('button', { name: 'Shape', exact: true })
    await trigger.press('Enter')
    await page.assertVisible(page.getByRole('menu'))
    await page.keyboard.press('Enter')

    await page.assertNotVisible(page.getByRole('menu'))
    await page.assertVisible(trigger.and(page.locator(':focus')))
  })

  test('can close an import error with long filenames on a landscape phone', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 568, height: 320 })
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Choose photos', exact: true }).click(),
    ])
    await chooser.setFiles(
      [1, 2, 3].map((index) => ({
        name: `${index}-${'M'.repeat(200)}.png`,
        mimeType: 'image/png',
        buffer: Buffer.from('invalid image'),
      }))
    )
    const error = page.getByRole('alert')
    await error.getByRole('button', { name: 'Close', exact: true }).click()
    assert.isFalse(await error.isVisible())
  })

  test('dismisses the image overflow warning by keyboard', async ({ visit, route, assert }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 320, height: 568 })
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Choose photos', exact: true }).click(),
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

test.group('Shared menu on a cloud draft', (group) => {
  group.each.setup(() => testUtils.db().truncate())

  test('wraps keyboard focus around enabled actions when languages are disabled', async (ctx) => {
    await ctx.browserContext.initiateSession({ domain: process.env.HOST })
    await ctx.browserContext.route('**/sw.js*', (request) => request.abort())
    const { page } = await openFailedDraft(ctx)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'More options', exact: true }).press('Enter')
    await page.assertDisabled(page.getByRole('menuitem', { name: 'English', exact: true }))

    const first = page.getByRole('menuitem', {
      name: 'Rename fanzine Keep this title',
      exact: true,
    })
    const last = page.getByRole('menuitem', { name: 'Save .fanzine', exact: true })
    const focused = page.locator(':focus')
    await page.keyboard.press('End')
    await page.assertVisible(last.and(focused))
    await page.keyboard.press('ArrowDown')
    await page.assertVisible(first.and(focused))
    await page.keyboard.press('ArrowUp')
    await page.assertVisible(last.and(focused))
    await page.keyboard.press('Home')
    await page.assertVisible(first.and(focused))
  })
})
