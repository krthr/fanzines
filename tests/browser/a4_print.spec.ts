import { test } from '@japa/runner'
import i18nManager from '@adonisjs/i18n/services/main'
import { samplePreviewPixels } from '#tests/helpers/png_decode'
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
      const samples: [xMm: number, yMm: number, color: string][] = [
        // Page order across both rows.
        [37, 52, '#be185d'],
        [111, 52, '#6d28d9'],
        [186, 52, '#1d4ed8'],
        [260, 52, '#0f766e'],
        [37, 158, '#374151'],
        [111, 158, '#c81e1e'],
        [186, 158, '#d97706'],
        [260, 158, '#15803d'],
        // Only the outer 5 mm of the sheet should go white.
        [4, 52, safe ? '#ffffff' : '#be185d'],
        [6, 52, '#be185d'],
        [291, 158, '#15803d'],
        [293, 158, safe ? '#ffffff' : '#15803d'],
        [260, 4, safe ? '#ffffff' : '#0f766e'],
        [260, 6, '#0f766e'],
        [260, 204, '#15803d'],
        [260, 206, safe ? '#ffffff' : '#15803d'],
        // Artwork meets across the folds and center cut in either mode.
        [73.25, 52, '#be185d'],
        [75.25, 52, '#6d28d9'],
        [147.5, 158, '#c81e1e'],
        [149.5, 158, '#d97706'],
        [221.75, 52, '#1d4ed8'],
        [223.75, 52, '#0f766e'],
        [111, 104, '#6d28d9'],
        [111, 106, '#c81e1e'],
      ]
      const sheet = inspectPdf(
        (await download.path())!,
        samples.map(([x, y]) => [x / 297, y / 210])
      ).pages[0]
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
      assert.deepEqual(
        image.samples,
        samples.map(([, , color]) => color)
      )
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
    const points: [number, number][] = [
      [0.01, 0.25],
      [0.247, 0.25],
      [0.253, 0.25],
      [0.375, 0.51],
    ]
    assert.deepEqual(await samplePreviewPixels(preview, points), [
      '#ffffff',
      '#be185d',
      '#6d28d9',
      '#c81e1e',
    ])
    await page.getByRole('switch', { name: '5 mm safe margin', exact: true }).click()
    const updated = preview.and(page.locator(`[src]:not([src="${initial}"])`))
    assert.deepEqual(await samplePreviewPixels(updated, points), [
      '#be185d',
      '#be185d',
      '#6d28d9',
      '#c81e1e',
    ])
  })

  test('rotates foreground artwork only on the top row with safe margins {safe}')
    .with([{ safe: true }, { safe: false }])
    .run(async ({ visit, route, assert }, { safe }) => {
      const page = await visit(route('localized.editor', { locale: 'en' }))
      await page.setViewportSize({ width: 1440, height: 900 })
      // The planner's orange bar must stay at the same physical position with either setting.
      const x = 15
      const y = 10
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

  // flow-allow flow-design-tests: only the rendered clipping region shows which paper edges will be blank.
  test('shows only the outer sheet margin on the folded cover for {mode}')
    .with([
      { mode: 'print with margins' },
      { mode: 'print without margins' },
      { mode: 'digital PDF' },
    ])
    .run(async ({ visit, route, assert }, { mode }) => {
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
      await cover.scrollIntoViewIfNeeded()
      // flow-allow testing.md: hit-test the actual clip because a clipped canvas still has full page dimensions.
      const visible = await cover.evaluate((panel) => {
        const paper = panel.getBoundingClientRect()
        const art = panel.querySelector('canvas')
        const painted = (x: number, y: number) =>
          panel.ownerDocument.elementFromPoint(
            paper.left + (paper.width * x) / 74.25,
            paper.top + (paper.height * y) / 105
          ) === art
        return [painted(2, 50), painted(72, 50), painted(37, 2), painted(37, 98), painted(37, 102)]
      })
      assert.deepEqual(visible, [true, true, true, true, mode !== 'print with margins'])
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
