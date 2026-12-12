import { test } from '@japa/runner'

test.group('Site footer', () => {
  test('links to the project repository safely from the {surface}')
    .with([
      { surface: 'footer', landmark: 'contentinfo' as const },
      { surface: 'terms of use', landmark: 'main' as const },
    ])
    .run(async ({ visit, route, assert }, { landmark }) => {
      const page = await visit(route('terms'))
      const link = page.getByRole(landmark).getByRole('link', { name: 'GitHub', exact: true })
      await page.assertVisible(link)
      assert.equal(await link.getAttribute('href'), 'https://github.com/krthr/fanzines')
      assert.equal(await link.getAttribute('target'), '_blank')
      const rel = await link.getAttribute('rel')
      assert.includeMembers(rel?.split(' ') ?? [], ['noopener', 'noreferrer'])
    })

  test('returns keyboard focus to the footer language button on Escape', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('home'))
    await page.setViewportSize({ width: 320, height: 568 })
    const trigger = page
      .getByRole('contentinfo')
      .getByRole('button', { name: 'Idioma: Español', exact: true })
    await trigger.scrollIntoViewIfNeeded()
    await trigger.press('Enter')
    await page.assertVisible(page.getByRole('menu'))
    await page.keyboard.press('Escape')

    await page.assertNotExists(page.getByRole('menu'))
    await page.assertVisible(trigger.and(page.locator(':focus')))
  })

  test('switches the current page language from the footer by keyboard at {width}px')
    .with([
      { width: 320, height: 568 },
      { width: 1440, height: 900 },
    ])
    .run(async ({ visit, route, assert }, { width, height }) => {
      const page = await visit(route('terms'))
      await page.setViewportSize({ width, height })
      const footer = page.getByRole('contentinfo')
      const trigger = footer.getByRole('button', { name: 'Idioma: Español', exact: true })
      await trigger.scrollIntoViewIfNeeded()
      await trigger.press('Space')
      const spanish = page.getByRole('menuitem', { name: 'Español', exact: true })
      await page.assertVisible(spanish.and(page.locator(':focus')))
      assert.equal(await spanish.getAttribute('aria-current'), 'page')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')

      await page.assertPath(route('localized.terms', { locale: 'en' }))
      await page.assertVisible(
        footer.getByRole('button', { name: 'Language: English', exact: true })
      )
    })
})
