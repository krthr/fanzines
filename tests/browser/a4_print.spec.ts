import { test } from '@japa/runner'
import i18nManager from '@adonisjs/i18n/services/main'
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

  test('rotates foreground artwork only on the top row with safe margins {safe}')
    .with([
      { safe: true, x: 18, y: 15.75 },
      { safe: false, x: 15, y: 10 },
    ])
    .run(async ({ visit, route, assert }, { safe, x, y }) => {
      const page = await visit(route('localized.editor', { locale: 'en' }))
      await page.setViewportSize({ width: 1440, height: 900 })
      // The planner's orange bar is centered at (15, 10) mm near the top left.
      await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
      await page
        .getByRole('button', { name: 'Add Planner cover to the front cover', exact: true })
        .click()
      await page.getByTestId('page-tile-p5').click()
      await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
      await page.getByRole('button', { name: 'Add Planner cover to page 5', exact: true }).click()
      await page.getByRole('button', { name: 'Review', exact: true }).click()
      if (!safe) await page.getByRole('switch', { name: '5 mm safe margin', exact: true }).click()
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download A4 PDF', exact: true }).click(),
      ])
      // Page 5 and the front cover share column two, on opposite sides of the cut.
      const sheet = inspectPdf((await download.path())!, [
        [(148.5 - x) / 297, (105 - y) / 210],
        [(74.25 + x) / 297, (105 + y) / 210],
        [(74.25 + x) / 297, y / 210],
        [(148.5 - x) / 297, (210 - y) / 210],
      ]).pages[0]
      assert.deepEqual(sheet.images[0].samples, ['#d25a36', '#d25a36', '#ffffff', '#ffffff'])
    })

  // flow-allow flow-design-tests: the folded preview's physical print scale is only observable through the artwork bounds.
  test('shows the correct artwork scale for {mode} on a phone')
    .with([
      { mode: 'print with margins', scale: 64.25 / 74.25 },
      { mode: 'print without margins', scale: 1 },
      { mode: 'digital PDF', scale: 1 },
    ])
    .run(async ({ visit, route, assert }, { mode, scale }) => {
      const page = await visit(route('localized.editor', { locale: 'en' }))
      await page.setViewportSize({ width: 390, height: 844 })
      await page.getByRole('button', { name: 'Review', exact: true }).click()
      await page.getByRole('button', { name: 'After folding', exact: true }).click()
      if (mode === 'print without margins') {
        await page.getByRole('switch', { name: '5 mm safe margin', exact: true }).click()
      }
      if (mode === 'digital PDF') {
        await page.getByRole('radio', { name: 'Digital PDF', exact: true }).check()
      }
      const cover = page.getByTestId('reader-page-front-cover')
      // flow-allow testing.md: the print margin is a ratio to the folded panel and is absent from the source bitmap.
      const margins = await cover.evaluate((panel) => {
        const paper = panel.getBoundingClientRect()
        const art = panel.querySelector('canvas')!.getBoundingClientRect()
        return [
          (art.left - paper.left) / paper.width,
          (paper.right - art.right) / paper.width,
          (art.top - paper.top) / paper.height,
          (paper.bottom - art.bottom) / paper.height,
        ]
      })
      for (const margin of margins) assert.closeTo(margin, (1 - scale) / 2, 0.001)
    })

  test('explains all three steps after downloading without guides in {locale}')
    .with([
      {
        locale: 'en' as const,
        fold: 'Crease the landscape sheet into four equal columns and two rows. Unfold it.',
        cut: 'Cut along the horizontal crease only across the two middle columns.',
        close: 'Fold lengthwise, print facing out. Push the ends together and close like a book.',
      },
      {
        locale: 'es' as const,
        fold: 'Con la hoja apaisada, marca cuatro columnas y dos filas iguales con dobleces. Despliega la hoja.',
        cut: 'Corta por el pliegue horizontal solo a lo largo de las dos columnas centrales.',
        close:
          'Dobla a lo largo con la impresión hacia fuera. Junta los extremos y cierra como un libro.',
      },
      {
        locale: 'fr' as const,
        fold: 'En format paysage, marquez les plis pour former quatre colonnes et deux rangées égales. Dépliez la feuille.',
        cut: 'Coupez le long du pli horizontal uniquement sur les deux colonnes du milieu.',
        close:
          'Pliez en longueur, face imprimée vers l’extérieur. Rapprochez les extrémités et refermez comme un livre.',
      },
      {
        locale: 'pt-br' as const,
        fold: 'Com a folha na horizontal, faça vincos para formar quatro colunas e duas linhas iguais. Desdobre a folha.',
        cut: 'Corte ao longo do vinco horizontal apenas nas duas colunas do meio.',
        close:
          'Dobre no sentido do comprimento, com a impressão para fora. Junte as pontas e feche como um livro.',
      },
    ])
    .run(async ({ visit, route }, { locale, fold, cut, close }) => {
      const i18n = i18nManager.locale(locale)
      const page = await visit(
        locale === 'es' ? route('editor') : route('localized.editor', { locale })
      )
      await page.setViewportSize({ width: 320, height: 640 })
      await page
        .getByRole('button', { name: i18n.t('editor.actions.addText'), exact: true })
        .click()
      await page.getByLabel(i18n.t('editor.canvas.editText'), { exact: true }).fill('Cover')
      await page.getByRole('button', { name: i18n.t('editor.topbar.review'), exact: true }).click()
      await page.getByRole('switch', { name: i18n.t('editor.review.guides'), exact: true }).click()
      await Promise.all([
        page.waitForEvent('download'),
        page
          .getByRole('button', { name: i18n.t('editor.review.downloadPrint'), exact: true })
          .click(),
      ])
      const dialog = page.getByRole('dialog', {
        name: i18n.t('editor.ready.dialogTitle'),
        exact: true,
      })
      await page.assertVisible(dialog.getByText(fold, { exact: true }))
      await page.assertVisible(dialog.getByText(cut, { exact: true }))
      await page.assertVisible(dialog.getByText(close, { exact: true }))
    })
})
