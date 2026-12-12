import { test } from '@japa/runner'

test('selects both covers by their carousel labels at {width}×{height}')
  .with([
    { width: 320, height: 568, frontLabel: 'Portada', backLabel: 'Contra' },
    { width: 390, height: 844, frontLabel: 'Portada', backLabel: 'Contra' },
    { width: 568, height: 320, frontLabel: 'Portada', backLabel: 'Contra' },
    { width: 1024, height: 768, frontLabel: '1 · Portada', backLabel: '5 · Contra' },
  ])
  .run(async ({ visit, route }, { width, height, frontLabel, backLabel }) => {
    const page = await visit(route('editor'))
    await page.setViewportSize({ width, height })
    await page.getByRole('button', { name: 'Revisar', exact: true }).click()
    await page.getByRole('radio', { name: 'Carrusel social (ZIP)', exact: true }).check()

    const slides = page.getByRole('group', { name: 'Diapositivas del carrusel', exact: true })
    const front = slides.getByRole('button', { name: 'Portada', exact: true })
    const back = slides.getByRole('button', { name: 'Contraportada', exact: true })
    const selected = slides.getByRole('button', { pressed: true })
    await page.assertText(selected, frontLabel)
    await page.assertText(back, backLabel)

    await back.click()
    await page.assertText(selected, backLabel)
    await page.assertVisible(page.getByText('05-back-cover.png', { exact: true }))
    await page.assertDisabled(
      page.getByRole('button', { name: 'Diapositiva siguiente', exact: true })
    )

    await front.click()
    await page.assertText(selected, frontLabel)
    await page.assertVisible(page.getByText('01-cover.png', { exact: true }))
    await page.assertDisabled(
      page.getByRole('button', { name: 'Diapositiva anterior', exact: true })
    )
  })
