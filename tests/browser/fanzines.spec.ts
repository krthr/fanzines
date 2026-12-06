import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'

test.group('Fanzines landing and locale switching', () => {
  test('hydrates pages without Vue hydration mismatches', async ({
    browserContext,
    route,
    assert,
  }) => {
    const routesToCheck = [
      route('home'),
      route('en.home'),
      route('editor'),
      route('en.editor'),
      route('session.create'),
      route('new_account.create'),
    ]

    const warnings: string[] = []
    for (const target of routesToCheck) {
      const page = await browserContext.newPage()
      page.on('console', (msg) => {
        const text = msg.text()
        if (text.includes('Hydration') || text.includes('[Vue warn]') || msg.type() === 'error') {
          warnings.push(`[${target}] (${msg.type()}) ${text}`)
        }
      })
      page.on('pageerror', (err) => {
        warnings.push(`[${target}] (pageerror) ${err.message}`)
      })
      await page.goto(target)
      await page.waitForLoadState('networkidle')
      await page.close()
    }

    assert.deepEqual(warnings, [])
  })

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

  test('serves the localized XML sitemap with hreflang alternates', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('home'))
    const response = await page.context().request.get(route('sitemap'))
    const body = await response.text()

    assert.equal(response.status(), 200)
    assert.include(response.headers()['content-type'] ?? '', 'application/xml')
    assert.include(body, '<urlset')
    assert.include(body, 'hreflang="es-CO"')
    assert.include(body, 'hreflang="en-US"')
    assert.include(body, '/editor</loc>')
    assert.include(body, '/en/editor</loc>')
  })

  test('renders the starter-kit login page cleanly alongside Fanzines routes', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('session.create'))

    await page.assertPath(route('session.create'))
    await page.assertVisible(page.getByRole('button', { name: 'Sign in', exact: true }))

    await page.goto(route('home'))
    await page.assertVisible(page.getByRole('link', { name: 'Crear mi fanzine', exact: true }))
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

    await page.assertNotVisible(textInput)
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
  })

  test('cancels inline text editing on Escape and keeps the text element selected', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('en.editor'))

    await page.getByRole('button', { name: 'Text', exact: true }).click()

    const textInput = page.getByLabel('Edit the zine text', { exact: true })
    await page.assertVisible(textInput)
    await textInput.fill('Uncommitted draft')
    await textInput.press('Escape')

    await page.assertNotVisible(textInput)
    await page.assertVisible(page.getByRole('heading', { name: 'Text', exact: true }))
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))
  })

  test('adds a shape, sets a custom hex color, and deletes it with the keyboard', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('en.editor'))

    await page.getByRole('button', { name: 'Shape', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Rectangle', exact: true }).click()

    await page.assertVisible(page.getByRole('heading', { name: 'Rectangle', exact: true }))
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    const customFillButton = page.getByRole('button', { name: 'Custom color', exact: true }).first()
    await customFillButton.click()

    const hexInput = page.getByLabel('Hex code', { exact: true })
    await page.assertVisible(hexInput)
    await hexInput.fill('#112233')
    await hexInput.press('Enter')

    await page.assertVisible(
      page.getByRole('button', { name: 'Custom color #112233, selected', exact: true })
    )

    await hexInput.press('Escape')
    await page.assertNotVisible(hexInput)

    await page.keyboard.press('Delete')
    await page.assertVisible(page.getByText('0 of 8 pages', { exact: true }))
  })

  test('uploads an image file and resets the zine after confirmation', async ({ visit, route }) => {
    const page = await visit(route('en.editor'))
    const fixturePath = app.makePath('tests/fixtures/blue-600x300.png')

    const fileChooserPromise = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Image', exact: true }).click()
    const fileChooser = await fileChooserPromise
    await fileChooser.setFiles(fixturePath)

    await page.assertVisible(page.getByRole('heading', { name: 'Image', exact: true }))
    await page.assertVisible(page.getByText('1 of 8 pages', { exact: true }))

    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Reset zine', exact: true }).click()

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

  test('opens the mobile shape menu and layouts drawer on a 360px viewport', async ({
    visit,
    route,
  }) => {
    const page = await visit(route('en.editor'))
    await page.setViewportSize({ width: 360, height: 700 })

    const shapeTrigger = page.getByRole('button', { name: '+ Shape', exact: true })
    await page.assertVisible(shapeTrigger)
    await shapeTrigger.click()

    const circleItem = page.getByRole('menuitem', { name: 'Circle', exact: true })
    await page.assertVisible(circleItem)
    await circleItem.click()

    await page.assertVisible(page.getByText('Circle', { exact: true }))
    await page.getByRole('button', { name: 'Delete', exact: true }).click()

    await page.getByRole('button', { name: 'Layouts', exact: true }).click()
    const layoutsDialog = page.getByRole('dialog', { name: 'Layouts', exact: true })
    await page.assertVisible(layoutsDialog)

    await page.keyboard.press('Escape')
    await page.assertNotVisible(layoutsDialog)
  })

  test('switches language inside the editor', async ({ visit, route }) => {
    const page = await visit(route('editor'))

    await page.assertVisible(page.getByRole('heading', { name: 'Editor de fanzines', exact: true }))
    await page.getByRole('link', { name: 'English', exact: true }).click()

    await page.assertPath(route('en.editor'))
    await page.assertVisible(page.getByRole('heading', { name: 'Zine editor', exact: true }))
  })
})
