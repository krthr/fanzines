import { test } from '@japa/runner'
import { samplePreviewPixel } from '#tests/helpers/png_decode'
import { applyDistinctPageColors, inspectPdf } from '#tests/helpers/pdf_inspect'

test.group('A4 print sheet', () => {
  test('keeps the physical grid with safe margins {safe} and guides {guides}')
    .with([
      { safe: true, guides: true, width: 1440, height: 900 },
      { safe: false, guides: true, width: 390, height: 844 },
      { safe: true, guides: false, width: 1023, height: 768 },
      { safe: false, guides: false, width: 1024, height: 768 },
    ])
    .run(async ({ visit, route, assert }, { safe, guides, width, height }) => {
      const page = await visit(route('localized.editor', { locale: 'en' }))
      await page.setViewportSize({ width: 1440, height: 900 })
      await applyDistinctPageColors(page)
      await page.setViewportSize({ width, height })
      await page.getByRole('button', { name: 'Review', exact: true }).click()
      if (!safe) await page.getByRole('switch', { name: '5 mm safe margin', exact: true }).click()
      if (!guides) {
        await page.getByRole('switch', { name: 'Cut and fold guides', exact: true }).click()
      }

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download A4 PDF', exact: true }).click(),
      ])
      // All eight panel centers, then either side of the safe border on both rows.
      const sheet = inspectPdf((await download.path())!, [
        [1 / 8, 1 / 4],
        [3 / 8, 1 / 4],
        [5 / 8, 1 / 4],
        [7 / 8, 1 / 4],
        [1 / 8, 3 / 4],
        [3 / 8, 3 / 4],
        [5 / 8, 3 / 4],
        [7 / 8, 3 / 4],
        [4 / 297, 1 / 4],
        [6 / 297, 1 / 4],
        [78.25 / 297, 3 / 4],
        [80.25 / 297, 3 / 4],
        [7 / 8, 6 / 210],
        [7 / 8, 8 / 210],
        [7 / 8, 202 / 210],
        [7 / 8, 204 / 210],
      ]).pages[0]
      const image = sheet.images[0]
      assert.deepEqual(
        [sheet.widthPt, sheet.heightPt, image.xPt, image.yPt, image.widthPt, image.heightPt].map(
          (pt) => Number(((pt * 25.4) / 72).toFixed(2))
        ),
        [297, 210, 0, 0, 297, 210]
      )
      const edge = safe ? 5 : 0
      assert.deepEqual(
        sheet.linesMm,
        guides
          ? [
              [74.25, edge, 74.25, 210 - edge],
              [148.5, edge, 148.5, 210 - edge],
              [222.75, edge, 222.75, 210 - edge],
              [edge, 105, 74.25, 105],
              [222.75, 105, 297 - edge, 105],
              [74.25, 105, 222.75, 105],
            ]
          : []
      )
      assert.deepEqual(image.samples, [
        '#be185d',
        '#6d28d9',
        '#1d4ed8',
        '#0f766e',
        '#374151',
        '#c81e1e',
        '#d97706',
        '#15803d',
        safe ? '#ffffff' : '#be185d',
        '#be185d',
        safe ? '#ffffff' : '#c81e1e',
        '#c81e1e',
        safe ? '#ffffff' : '#0f766e',
        '#0f766e',
        '#15803d',
        safe ? '#ffffff' : '#15803d',
      ])
    })

  test('updates the sheet artwork after the margin switch changes', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    await applyDistinctPageColors(page)
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    const preview = page.getByRole('img', { name: "Preview of the zine's A4 sheet", exact: true })
    const initial = await preview.getAttribute('src')
    assert.equal(await samplePreviewPixel(preview, 4, 4), '#ffffff')
    await page.getByRole('switch', { name: '5 mm safe margin', exact: true }).click()
    const updated = preview.and(page.locator(`[src]:not([src="${initial}"])`))
    assert.equal(await samplePreviewPixel(updated, 4, 4), '#be185d')
  })

  test('explains the center cut after downloading without guides', async ({ visit, route }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 320, height: 640 })
    await page.getByRole('button', { name: '+ Text', exact: true }).click()
    await page.getByLabel('Edit the zine text', { exact: true }).fill('Cover')
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    await page.getByRole('switch', { name: 'Cut and fold guides', exact: true }).click()
    await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download A4 PDF', exact: true }).click(),
    ])
    const dialog = page.getByRole('dialog', { name: 'Your zine is ready', exact: true })
    await page.assertVisible(
      dialog.getByText('Cut along the horizontal crease only across the two middle columns.', {
        exact: true,
      })
    )
  })
})
