import { test } from '@japa/runner'

test('selects both covers by their short carousel labels at {width}×{height}')
  .with([
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 568, height: 320 },
  ])
  .run(async ({ visit, route }, viewport) => {
    const page = await visit(route('editor'))
    await page.setViewportSize(viewport)
    await page.getByRole('button', { name: 'Revisar', exact: true }).click()
    await page.getByRole('radio', { name: 'Carrusel social (ZIP)', exact: true }).check()

    const slides = page.getByRole('group', { name: 'Diapositivas del carrusel', exact: true })
    const front = slides.getByRole('button', { name: 'Portada', exact: true })
    const back = slides.getByRole('button', { name: 'Contraportada', exact: true })
    const selected = slides.getByRole('button', { pressed: true })
    await page.assertText(selected, 'Portada')
    await page.assertText(back, 'Contra')

    await back.click()
    await page.assertText(selected, 'Contra')
    await page.assertVisible(page.getByText('05-back-cover.png', { exact: true }))
    await page.assertDisabled(
      page.getByRole('button', { name: 'Diapositiva siguiente', exact: true })
    )

    await front.click()
    await page.assertText(selected, 'Portada')
    await page.assertVisible(page.getByText('01-cover.png', { exact: true }))
    await page.assertDisabled(
      page.getByRole('button', { name: 'Diapositiva anterior', exact: true })
    )
  })
