import { test } from '@japa/runner'

test.group('Editor inspector', () => {
  test('omits the starter promo from the phone drawer during the intro', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 320, height: 568 })
    await page.assertVisible(page.getByRole('button', { name: 'Use a template', exact: true }))
    await page.getByRole('button', { name: 'Page layouts', exact: true }).click()
    await page.getByRole('tab', { name: 'Page', exact: true }).click()
    await page.assertVisible(
      page.getByRole('radiogroup', { name: 'Page paper texture', exact: true })
    )
    await page.assertNotExists(page.getByRole('heading', { name: '8-page starters', exact: true }))
  })

  test('omits the starter promo after adding a layout at {width}px')
    .with([{ width: 1023 }, { width: 1024 }])
    .run(async ({ visit, route }, { width }) => {
      const page = await visit(route('localized.editor', { locale: 'en' }))
      await page.setViewportSize({ width, height: 768 })
      const layouts = page.getByRole('button', { name: 'Page layouts', exact: true })
      if (width < 1024) await layouts.click()
      else await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
      await page
        .getByRole('button', { name: 'Add Classic cover to the front cover', exact: true })
        .click()
      await page.assertVisible(page.getByText('Layout added', { exact: true }))
      if (width < 1024) await layouts.click()
      await page.getByRole('tab', { name: 'Page', exact: true }).click()
      await page.assertVisible(
        page.getByRole('radiogroup', { name: 'Page paper texture', exact: true })
      )
      await page.assertNotExists(
        page.getByRole('heading', { name: '8-page starters', exact: true })
      )
    })

  test('shows the selected font category in the Portuguese phone inspector', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'pt-br' }))
    await page.setViewportSize({ width: 320, height: 568 })
    await page.getByRole('button', { name: '+ Texto', exact: true }).click()
    await page.getByRole('button', { name: 'Ajustes', exact: true }).click()
    await page.getByRole('button', { name: 'Fonte: Outfit', exact: true }).click()
    const category = 'Máquina de escrever'
    await page
      .getByRole('group', { name: category, exact: true })
      .getByRole('option', { name: 'IBM Plex Mono', exact: true })
      .click()
    const font = page.getByRole('button', { name: 'Fonte: IBM Plex Mono', exact: true })
    await page.assertVisible(font.getByText(category, { exact: true }))
  })
})
