import { test } from '@japa/runner'
import {
  NO_PAINT,
  PAGE_IDS,
  type ImageElement,
  type LineElement,
  type PageId,
  type PatternElement,
  type RectElement,
  type TextElement,
} from '../types/zine.js'
import {
  A4_H_MM,
  A4_W_MM,
  IMPOSED_PAGE_IDS,
  IMPOSITION_SLOTS,
  PAGE_H,
  PAGE_W,
  PANEL_H_MM,
  PANEL_W_MM,
  READING_SPREADS,
  SAFE_MARGIN,
  canAlignElementHorizontally,
  canAlignElementVertically,
  canFitToPage,
  clampToPage,
  getAlignedElementX,
  getAlignedElementY,
  getFacingPageId,
  getImposedGroupTransform,
  getPageFitBounds,
  getPageSide,
  getPaintedBounds,
  getRotatedBounds,
  isElementHorizontallyAligned,
  isElementVerticallyAligned,
  mmToUnits,
  ptToUnits,
  unitsToMm,
  unitsToPt,
} from '../utils/zine_layout.js'

test.group('zineLayout', () => {
  test('defines an 8-panel A4 landscape grid matching the physical fold', ({ assert }) => {
    assert.closeTo(PANEL_W_MM, A4_W_MM / 4, 1e-6)
    assert.closeTo(PANEL_H_MM, A4_H_MM / 2, 1e-6)
    assert.closeTo(PAGE_H / PAGE_W, PANEL_H_MM / PANEL_W_MM, 1e-6)

    assert.lengthOf(IMPOSED_PAGE_IDS, PAGE_IDS.length)
    assert.deepEqual(new Set(IMPOSED_PAGE_IDS), new Set(PAGE_IDS))

    assert.deepEqual(IMPOSITION_SLOTS, {
      'p6': { col: 0, row: 0, rotation: 180 },
      'p5': { col: 1, row: 0, rotation: 180 },
      'p4': { col: 2, row: 0, rotation: 180 },
      'p3': { col: 3, row: 0, rotation: 180 },
      'back-cover': { col: 0, row: 1, rotation: 0 },
      'front-cover': { col: 1, row: 1, rotation: 0 },
      'p1': { col: 2, row: 1, rotation: 0 },
      'p2': { col: 3, row: 1, rotation: 0 },
    })
  })

  test('maps every panel onto its exact A4 grid cell without gaps or overlap', ({ assert }) => {
    for (const pageId of IMPOSED_PAGE_IDS) {
      const slot = IMPOSITION_SLOTS[pageId]
      const transform = getImposedGroupTransform(slot)
      const bounds = getRotatedBounds({
        x: transform.x,
        y: transform.y,
        width: PANEL_W_MM,
        height: PANEL_H_MM,
        rotation: transform.rotation,
      })

      assert.closeTo(bounds.left, slot.col * PANEL_W_MM, 1e-8)
      assert.closeTo(bounds.right, (slot.col + 1) * PANEL_W_MM, 1e-8)
      assert.closeTo(bounds.top, slot.row * PANEL_H_MM, 1e-8)
      assert.closeTo(bounds.bottom, (slot.row + 1) * PANEL_H_MM, 1e-8)
    }
  })

  test('computes rotated bounds accurately for cardinal and diagonal angles', ({ assert }) => {
    const box = { x: 100, y: 200, width: 300, height: 150, rotation: 0 }
    assert.deepEqual(getRotatedBounds(box), { left: 100, right: 400, top: 200, bottom: 350 })

    const at90 = getRotatedBounds({ ...box, rotation: 90 })
    assert.closeTo(at90.left, -50, 1e-8)
    assert.closeTo(at90.right, 100, 1e-8)
    assert.closeTo(at90.top, 200, 1e-8)
    assert.closeTo(at90.bottom, 500, 1e-8)

    const diag = 100 * Math.SQRT1_2
    const at45 = getRotatedBounds({ x: 0, y: 0, width: 100, height: 100, rotation: 45 })
    assert.closeTo(at45.left, -diag, 1e-8)
    assert.closeTo(at45.right, diag, 1e-8)
    assert.closeTo(at45.top, 0, 1e-8)
    assert.closeTo(at45.bottom, 2 * diag, 1e-8)
  })

  test('clamps page coordinates safely including NaN and infinities', ({ assert }) => {
    assert.equal(clampToPage(-1500, 1000), -1000)
    assert.equal(clampToPage(500, 1000), 500)
    assert.equal(clampToPage(2500, 1000), 2000)
    assert.equal(clampToPage(-Infinity, 1000), -1000)
    assert.equal(clampToPage(Infinity, 1000), 2000)
    assert.equal(clampToPage(Number.NaN, 1000), 0)
  })

  test('round-trips between page units, millimetres, and typographic points', ({ assert }) => {
    assert.closeTo(unitsToMm(PAGE_W), PANEL_W_MM, 1e-10)
    assert.closeTo(unitsToMm(PAGE_H), PANEL_H_MM, 1e-10)
    assert.closeTo(unitsToPt(mmToUnits(25.4)), 72, 1e-10)
    assert.closeTo(unitsToPt(ptToUnits(26)), 26, 1e-10)
  })

  test('maps reading spreads, facing pages, and page sides', ({ assert }) => {
    const flattened = READING_SPREADS.flat().filter((pageId): pageId is PageId => pageId !== null)
    assert.deepEqual(flattened, [...PAGE_IDS])

    assert.isNull(getFacingPageId('front-cover'))
    assert.isNull(getFacingPageId('back-cover'))
    assert.equal(getFacingPageId('p1'), 'p2')
    assert.equal(getFacingPageId('p2'), 'p1')
    assert.equal(getPageSide('front-cover'), 'right')
    assert.equal(getPageSide('p1'), 'left')
    assert.equal(getPageSide('back-cover'), 'left')
  })

  test('expands painted bounds by half stroke for shapes and lines including rotation', ({
    assert,
  }) => {
    const strokedRect: RectElement = {
      id: 'r1',
      pageId: 'p1',
      type: 'rect',
      x: 100,
      y: 200,
      width: 300,
      height: 150,
      rotation: 0,
      opacity: 1,
      fill: NO_PAINT,
      stroke: '#0b0a09',
      strokeWidth: 20,
    }
    assert.deepEqual(getPaintedBounds(strokedRect), {
      left: 90,
      right: 410,
      top: 190,
      bottom: 360,
    })

    const unstrokedRect: RectElement = { ...strokedRect, stroke: NO_PAINT }
    assert.deepEqual(getPaintedBounds(unstrokedRect), {
      left: 100,
      right: 400,
      top: 200,
      bottom: 350,
    })

    const thickLine: LineElement = {
      id: 'l1',
      pageId: 'p1',
      type: 'line',
      x: 50,
      y: 80,
      width: 200,
      height: 0,
      rotation: 0,
      opacity: 1,
      stroke: '#0b0a09',
      strokeWidth: 16,
    }
    assert.deepEqual(getPaintedBounds(thickLine), {
      left: 50,
      right: 250,
      top: 72,
      bottom: 88,
    })

    const verticalLine: LineElement = { ...thickLine, rotation: 90 }
    const vBounds = getPaintedBounds(verticalLine)
    assert.closeTo(vBounds.left, 42, 1e-8)
    assert.closeTo(vBounds.right, 58, 1e-8)
    assert.closeTo(vBounds.top, 80, 1e-8)
    assert.closeTo(vBounds.bottom, 280, 1e-8)
  })

  test('aligns stroked and rotated elements by painted edges and detects immovability', ({
    assert,
  }) => {
    const strokedRect: RectElement = {
      id: 'r2',
      pageId: 'p1',
      type: 'rect',
      x: 200,
      y: 200,
      width: 200,
      height: 100,
      rotation: 0,
      opacity: 1,
      fill: '#ffffff',
      stroke: '#0b0a09',
      strokeWidth: 20,
    }

    assert.equal(getAlignedElementX(strokedRect, 'left'), 10)
    assert.equal(getAlignedElementX(strokedRect, 'center'), (PAGE_W - 220) / 2 + 10)
    assert.equal(getAlignedElementX(strokedRect, 'right'), PAGE_W - 210)
    assert.equal(getAlignedElementY(strokedRect, 'top'), 10)
    assert.closeTo(getAlignedElementY(strokedRect, 'middle'), (PAGE_H - 120) / 2 + 10, 1e-8)
    assert.closeTo(getAlignedElementY(strokedRect, 'bottom'), PAGE_H - 110, 1e-8)

    const leftAligned: RectElement = { ...strokedRect, x: 10.4 }
    assert.isTrue(isElementHorizontallyAligned(leftAligned, 'left'))
    assert.isFalse(isElementHorizontallyAligned(leftAligned, 'center'))

    const fullPage: RectElement = {
      ...strokedRect,
      x: 0,
      y: 0,
      width: PAGE_W,
      height: PAGE_H,
      stroke: NO_PAINT,
    }
    assert.isFalse(canAlignElementHorizontally(fullPage))
    assert.isFalse(canAlignElementVertically(fullPage))
    assert.isFalse(isElementHorizontallyAligned(fullPage, 'left'))
    assert.isFalse(isElementVerticallyAligned(fullPage, 'top'))
  })

  test('computes cover and contain page-fit bounds for images and paper patterns only', ({
    assert,
  }) => {
    const landscapePhoto: ImageElement = {
      id: 'img1',
      pageId: 'p1',
      type: 'image',
      src: 'blob:photo',
      x: 10,
      y: 20,
      width: 400,
      height: 200,
      rotation: 15,
      opacity: 1,
      naturalWidth: 2000,
      naturalHeight: 1000,
    }

    assert.isTrue(canFitToPage(landscapePhoto))
    const contain = getPageFitBounds(landscapePhoto, 'contain')!
    assert.closeTo(contain.width, PAGE_W, 1e-8)
    assert.closeTo(contain.height, PAGE_W / 2, 1e-8)
    assert.closeTo(contain.x, 0, 1e-8)
    assert.closeTo(contain.y, (PAGE_H - PAGE_W / 2) / 2, 1e-8)

    const cover = getPageFitBounds(landscapePhoto, 'cover')!
    assert.closeTo(cover.height, PAGE_H, 1e-8)
    assert.closeTo(cover.width, PAGE_H * 2, 1e-8)
    assert.closeTo(cover.x, (PAGE_W - PAGE_H * 2) / 2, 1e-8)
    assert.closeTo(cover.y, 0, 1e-8)

    const pattern: PatternElement = {
      id: 'pat1',
      pageId: 'p1',
      type: 'pattern',
      pattern: 'lined',
      spacing: 40,
      stroke: '#b8b3aa',
      strokeWidth: 4,
      x: 0,
      y: 0,
      width: 500,
      height: 500,
      rotation: 0,
      opacity: 1,
    }
    assert.isTrue(canFitToPage(pattern))
    assert.deepEqual(getPageFitBounds(pattern, 'cover'), {
      x: 0,
      y: 0,
      width: PAGE_W,
      height: PAGE_H,
    })
    assert.deepEqual(getPageFitBounds(pattern, 'contain'), {
      x: SAFE_MARGIN,
      y: SAFE_MARGIN,
      width: PAGE_W - SAFE_MARGIN * 2,
      height: PAGE_H - SAFE_MARGIN * 2,
    })

    const text: TextElement = {
      id: 't1',
      pageId: 'p1',
      type: 'text',
      text: 'Zine',
      fontFamily: 'Anton',
      fontSize: 48,
      fontStyle: 'normal',
      fill: '#0b0a09',
      align: 'left',
      lineHeight: 1.2,
      x: 50,
      y: 50,
      width: 300,
      height: 80,
      rotation: 0,
      opacity: 1,
    }
    assert.isFalse(canFitToPage(text))
    assert.isNull(getPageFitBounds(text, 'cover'))
  })
})
