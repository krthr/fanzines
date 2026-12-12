import { test } from '@japa/runner'
import { PAGE_IDS } from '../types/zine.js'
import {
  DIGITAL_PAGE_H_MM,
  DIGITAL_PAGE_W_MM,
  getDigitalPdfPageSpecs,
} from '../utils/export_pdf.js'
import { A4_H_MM, A4_W_MM } from '../utils/zine_layout.js'

test.group('exportPdf', () => {
  test('builds 8 portrait pages in reading order for the pages layout', ({ assert }) => {
    const specs = getDigitalPdfPageSpecs('pages')

    assert.lengthOf(specs, 8)
    assert.deepEqual(
      specs.map((spec) => spec.pageIds),
      PAGE_IDS.map((pageId) => [pageId])
    )

    for (const spec of specs) {
      assert.equal(spec.orientation, 'portrait')
      assert.closeTo(spec.widthMm, 148.5, 1e-6)
      assert.closeTo(spec.heightMm, 210, 1e-6)
    }
  })

  test('builds 5 mixed portrait and landscape pages for the spreads layout', ({ assert }) => {
    const specs = getDigitalPdfPageSpecs('spreads')

    assert.deepEqual(specs, [
      {
        pageIds: ['front-cover'],
        widthMm: DIGITAL_PAGE_W_MM,
        heightMm: DIGITAL_PAGE_H_MM,
        orientation: 'portrait',
      },
      {
        pageIds: ['p1', 'p2'],
        widthMm: A4_W_MM,
        heightMm: A4_H_MM,
        orientation: 'landscape',
      },
      {
        pageIds: ['p3', 'p4'],
        widthMm: A4_W_MM,
        heightMm: A4_H_MM,
        orientation: 'landscape',
      },
      {
        pageIds: ['p5', 'p6'],
        widthMm: A4_W_MM,
        heightMm: A4_H_MM,
        orientation: 'landscape',
      },
      {
        pageIds: ['back-cover'],
        widthMm: DIGITAL_PAGE_W_MM,
        heightMm: DIGITAL_PAGE_H_MM,
        orientation: 'portrait',
      },
    ])

    assert.deepEqual(
      specs.flatMap((spec) => spec.pageIds),
      [...PAGE_IDS]
    )
  })
})
