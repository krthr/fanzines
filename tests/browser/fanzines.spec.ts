import { test } from '@japa/runner'

test.group('Fanzines landing and locale switching', () => {
  test('renders the Spanish landing page at / and switches to English at /en', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('home'))

    await page.assertPath(route('home'))
    await page.assertTitleContains('Crea y exporta un fanzine A4')
    await page.assertVisible(page.getByRole('link', { name: 'Crear mi fanzine', exact: true }))

    await page.getByRole('link', { name: 'English', exact: true }).first().click()

    await page.assertPath(route('en.home'))
    await page.assertTitleContains('Make and print an A4 zine')
    await page.assertVisible(page.getByRole('link', { name: 'Make my zine', exact: true }))
  })

  test('navigates from the landing page to the editor in the current language', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('en.home'))
    await page.getByRole('link', { name: 'Open editor', exact: true }).click()

    await page.assertPath(route('en.editor'))
    await page.assertVisible(page.getByRole('heading', { name: 'Zine editor', exact: true }))
  })
})

test.group('Fanzines editor', () => {
  test('adds text and updates the filled page counter', async ({ visit, route }) => {
    const page = await visit(route('en.editor'))

    await page.assertVisible(page.getByRole('button', { name: 'Text', exact: true }))
    await page.getByRole('button', { name: 'Text', exact: true }).click()

    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(textInput)
    await textInput.fill('Hello Zine')
    await textInput.press('Control+Enter')

    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
  })

  test('adds a shape from the shape menu and deletes it with the keyboard', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('en.editor'))

    await page.getByRole('button', { name: 'Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Rectangle', exact: true }).click()

    await page.assertVisible(page.getByRole('heading', { name: 'Rectangle', exact: true }))
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    await page.keyboard.press('Delete')
    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
  })

  test('applies a page layout and undoes it via the toast action', async ({ visit, route }) => {
    const page = await visit(route('en.editor'))

    await page
      .getByRole('button', { name: 'Add Classic cover to the front cover', exact: true })
      .click()

    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
    await page.assertVisible(page.getByText('Layout added', { exact: true }))

    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
  })

  test('navigates between pages and opens sheet review mode', async ({ visit, route }) => {
    const page = await visit(route('en.editor'))

    await page.getByTestId('page-tile-p1').click()
    await page.assertVisible(page.getByRole('heading', { name: 'Page 1', exact: true }))
    await page.assertVisible(page.getByTestId('facing-page'))

    await page.getByRole('button', { name: 'Review and print', exact: true }).click()
    await page.assertVisible(
      page.getByRole('heading', { name: 'Review before you download', exact: true })
    )
    await page.assertVisible(page.getByTestId('sheet-preview'))
  })

  test('switches language inside the editor', async ({ visit, route }) => {
    const page = await visit(route('editor'))

    await page.assertVisible(page.getByRole('heading', { name: 'Editor de fanzines', exact: true }))
    await page.getByRole('link', { name: 'English', exact: true }).click()

    await page.assertPath(route('en.editor'))
    await page.assertVisible(page.getByRole('heading', { name: 'Zine editor', exact: true }))
  })
})
