import assert from 'node:assert/strict'
import type { Browser } from 'playwright'
import { addPhoto, button, exportFile, freshPage } from '../helpers/e2e_editor.ts'
import {
  applyDistinctPageColors,
  DIGITAL_PAGE_COLORS,
  DIGITAL_LANDSCAPE_WIDTH_PT,
  DIGITAL_PAGE_HEIGHT_PT,
  DIGITAL_PORTRAIT_WIDTH_PT,
  inspectPdf,
} from '../helpers/pdf_inspect.ts'
import { getCarouselSlidePageCenters, inspectZipPngArchive } from '../helpers/zip_inspect.ts'

// flow-allow testing.md: compare real browser downloads from the same artwork across all three formats.
export async function exportArtwork(browser: Browser, url: string) {
  await using page = await freshPage(browser, url)
  await page.goto(url + '/en/editor')
  await applyDistinctPageColors(page)
  await button(page, 'Page 6').click()
  await button(page, 'Page').click()
  await addPhoto(page)
  // Place the photo above the midpoint. It must appear below it on the rotated sheet.
  const box = await page.getByTestId('active-page').boundingBox()
  assert.ok(box)
  const x = box.x + box.width / 2
  await page.mouse.move(x, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(x, box.y + box.height * 0.28, { steps: 10 })
  await page.mouse.up()
  await button(page, 'Review').click()
  const blue = '#2f5bea'
  const colors = DIGITAL_PAGE_COLORS.map((c) => c.hex)
  const close = (actual: number, expected: number) =>
    assert.ok(Math.abs(actual - expected) < 0.5, `${actual} ≈ ${expected}`)
  const print = inspectPdf(await exportFile(page, 'Download A4 PDF'))
  assert.equal(print.pageCount, 1)
  const sheet = print.pages[0]
  close(sheet.widthPt, DIGITAL_LANDSCAPE_WIDTH_PT)
  close(sheet.heightPt, DIGITAL_PAGE_HEIGHT_PT)
  assert.equal(sheet.images.length, 1)
  const raster = sheet.images[0]
  close(raster.heightPt, (200 * 72) / 25.4)
  close(raster.widthPt, (((200 * 297) / 210) * 72) / 25.4)
  close(raster.xPt, (sheet.widthPt - raster.widthPt) / 2)
  close(raster.yPt, (sheet.heightPt - raster.heightPt) / 2)
  assert.ok(Math.abs(raster.width - 3508) <= 1 && Math.abs(raster.height - 2480) <= 1)
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => raster.sample((i + 0.5) / 4, 0.25)),
    colors.slice(3, 7).reverse()
  )
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => raster.sample((i + 0.5) / 4, 0.75)),
    [colors[7], ...colors.slice(0, 3)]
  )
  assert.equal(raster.sample(0.125, 0.36), blue)
  assert.equal(raster.sample(0.125, 0.14), colors[6])

  await page.getByRole('radio', { name: 'Digital PDF', exact: true }).check()
  const digital = inspectPdf(await exportFile(page, 'Download digital PDF'))
  assert.equal(digital.pageCount, 8)
  assert.deepEqual(
    digital.pages.map((panel) => {
      close(panel.widthPt, DIGITAL_PORTRAIT_WIDTH_PT)
      close(panel.heightPt, DIGITAL_PAGE_HEIGHT_PT)
      assert.equal(panel.images.length, 1)
      const image = panel.images[0]
      close(image.widthPt, panel.widthPt)
      close(image.heightPt, panel.heightPt)
      close(image.xPt, 0)
      close(image.yPt, 0)
      return image.centerHex
    }),
    colors
  )
  assert.equal(digital.pages[6].images[0].sample(0.5, 0.28), blue)

  await page.getByRole('radio', { name: 'Social carousel (ZIP)', exact: true }).check()
  const { entries } = inspectZipPngArchive(await exportFile(page, 'Download ZIP (5 PNG)'))
  const centers = getCarouselSlidePageCenters('4:5')
  assert.deepEqual(
    entries.map((entry) => entry.name),
    [
      '01-cover.png',
      '02-spread-1-2.png',
      '03-spread-3-4.png',
      '04-spread-5-6.png',
      '05-back-cover.png',
    ]
  )
  assert.deepEqual(
    entries.flatMap((entry, index) => {
      assert.ok(entry.crcValid)
      assert.equal(entry.width, 1080)
      assert.equal(entry.height, 1350)
      return centers[index].map((point) => entry.samplePixel(point.x, point.y))
    }),
    colors
  )
  const [left, right] = centers[3]
  const height = ((right.x - left.x) * 210) / 148.5
  assert.equal(entries[3].samplePixel(right.x, Math.round(right.y - height * 0.22)), blue)
}
