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
      if (safe) await page.getByRole('switch', { name: '5 mm safe margin', exact: true }).click()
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
        // Paper backgrounds meet across the folds and center cut in either mode.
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
    const margin = page.getByRole('switch', { name: '5 mm safe margin', exact: true })
    assert.equal(await margin.getAttribute('aria-checked'), 'false')
    const initial = await preview.getAttribute('src')
    const points: [number, number][] = [
      [0.01, 0.25],
      [0.247, 0.25],
      [0.253, 0.25],
      [0.375, 0.51],
    ]
    assert.deepEqual(await samplePreviewPixels(preview, points), [
      '#be185d',
      '#be185d',
      '#6d28d9',
      '#c81e1e',
    ])
    await margin.click()
    const updated = preview.and(page.locator(`[src]:not([src="${initial}"])`))
    assert.deepEqual(await samplePreviewPixels(updated, points), [
      '#ffffff',
      '#be185d',
      '#6d28d9',
      '#c81e1e',
    ])
  })

  test('keeps a full-page photo frame intact in the safe preview and PDF', async ({
    visit,
    route,
    assert,
  }) => {
    const page = await visit(route('localized.editor', { locale: 'en' }))
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByTestId('page-tile-back-cover').click()
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Image', exact: true }).click(),
    ])
    await chooser.setFiles({
      name: 'framed.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="990" height="1400">
        <rect width="990" height="1400" fill="#0000ff"/>
        <rect x="40" y="40" width="910" height="1320" fill="#ff0000"/>
      </svg>`),
    })
    await page.getByRole('button', { name: 'Fill', exact: true }).first().click()
    await page.getByRole('button', { name: 'Review', exact: true }).click()
    const preview = page.getByRole('img', { name: "Preview of the zine's A4 sheet", exact: true })
    const initial = await preview.getAttribute('src')
    await page.getByRole('switch', { name: '5 mm safe margin', exact: true }).click()
    const updated = preview.and(page.locator(`[src]:not([src="${initial}"])`))
    const points: [number, number][] = [
      [3 / 297, 0.75],
      [6.5 / 297, 0.75],
      [73 / 297, 0.75],
      [0.125, 108.5 / 210],
      [0.125, 203.5 / 210],
      [0.125, 0.75],
    ]
    const frame = ['#ffffff', '#0000ff', '#0000ff', '#0000ff', '#0000ff', '#ff0000']
    assert.deepEqual(await samplePreviewPixels(updated, points), frame)
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download A4 PDF', exact: true }).click(),
    ])
    assert.deepEqual(inspectPdf((await download.path())!, points).pages[0].images[0].samples, frame)
  })

  test('rotates foreground artwork only on the top row with safe margins {safe}')
    .with([{ safe: true }, { safe: false }])
    .run(async ({ visit, route, assert }, { safe }) => {
      const page = await visit(route('localized.editor', { locale: 'en' }))
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
      await page
        .getByRole('button', { name: 'Add Planner cover to the front cover', exact: true })
        .click()
      await page.getByTestId('page-tile-p5').click()
      await page.getByRole('tab', { name: 'Layouts', exact: true }).click()
      await page.getByRole('button', { name: 'Add Planner cover to page 5', exact: true }).click()
      await page.getByRole('button', { name: 'Review', exact: true }).click()
      if (safe) await page.getByRole('switch', { name: '5 mm safe margin', exact: true }).click()
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download A4 PDF', exact: true }).click(),
      ])
      // The 8–22 mm bar sits 9–11.1 mm down. In safe mode the front cover
      // starts at its left spine, page 5 at its right spine, before rotation.
      const sheet = inspectPdf((await download.path())!, [
        [(74.25 + 10) / 297, (105 + 9.5) / 210],
        [(74.25 + 10) / 297, (105 + 11.7) / 210],
        [(148.5 - 10) / 297, (105 - 10) / 210],
        [(148.5 - 15) / 297, (105 - 11.7) / 210],
        [(148.5 - 10) / 297, (105 - 11.7) / 210],
      ]).pages[0]
      const orange = '#d25a36'
      const white = '#ffffff'
      assert.deepEqual(
        sheet.images[0].samples,
        safe ? [white, orange, white, orange, white] : [orange, white, orange, white, white]
      )
    })

  test('shows the planner artwork at its exported scale in {mode}')
    .with([
      { mode: 'print with margins' },
      { mode: 'print without margins' },
      { mode: 'digital PDF' },
    ])
    .run(async ({ visit, route, assert }, { mode }) => {
      const page = await visit(
        `${route('localized.editor', { locale: 'en' })}?template=pocket-planner`
      )
      await page.setViewportSize({ width: 390, height: 844 })
      await page.getByRole('button', { name: 'Review', exact: true }).click()
      if (mode !== 'print without margins') {
        await page.getByRole('switch', { name: '5 mm safe margin', exact: true }).click()
      }
      if (mode === 'digital PDF') {
        await page.getByRole('radio', { name: 'Digital PDF', exact: true }).check()
      } else {
        await page.getByRole('button', { name: 'After folding', exact: true }).click()
      }
      const cover = page.getByTestId('reader-page-front-cover').locator('canvas[width]')
      const bar = await cover.evaluate((canvas) => {
        const ctx = canvas.getContext('2d')!
        const x = Math.floor((canvas.width * 15) / 74.25)
        const pixels = ctx.getImageData(x, 0, 1, canvas.height).data
        const rows = []
        for (let y = 0; y < canvas.height; y++) {
          if (pixels[4 * y] - pixels[4 * y + 1] > 80) rows.push(y + 0.5)
        }
        return ((rows[0] + rows[rows.length - 1]) * 105) / (2 * canvas.height)
      })
      assert.closeTo(bar, mode === 'print with margins' ? 11.44 : 10.05, 0.55)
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
