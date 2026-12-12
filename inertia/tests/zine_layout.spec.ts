import { test } from '@japa/runner'
import { PAGE_IDS, type PageId } from '../types/zine.js'
import {
  A4_H_MM,
  A4_W_MM,
  IMPOSED_PAGE_IDS,
  IMPOSITION_SLOTS,
  MM_PER_UNIT,
  PAGE_H,
  PAGE_W,
  PANEL_H_MM,
  PANEL_SIZE_LABEL,
  PANEL_W_MM,
  PT_PER_UNIT,
  READING_SPREADS,
  SAFE_MARGIN,
  SAFE_MARGIN_MM,
  clampToPage,
  formatElementSize,
  formatMmSize,
  getFacingPageId,
  getImposedGroupTransform,
  getPrintArtworkTransform,
  getSheetEdgeInsets,
  getPageSide,
  getRotatedBounds,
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

  test('reserves only paper edges when the panels are read upright', ({ assert }) => {
    for (const pageId of IMPOSED_PAGE_IDS) {
      const { left, right, bottom } = getSheetEdgeInsets(IMPOSITION_SLOTS[pageId])
      assert.closeTo(unitsToMm(left), ['back-cover', 'p3'].includes(pageId) ? 5 : 0, 1e-8)
      assert.closeTo(unitsToMm(right), ['p2', 'p6'].includes(pageId) ? 5 : 0, 1e-8)
      assert.closeTo(unitsToMm(bottom), 5, 1e-8)
    }
  })

  test('fits the entire design against the spine at one scale on all eight pages', ({ assert }) => {
    for (const pageId of IMPOSED_PAGE_IDS) {
      const { x, y, scaleX, scaleY } = getPrintArtworkTransform(pageId)
      const leftPage = ['back-cover', 'p1', 'p3', 'p5'].includes(pageId)
      assert.closeTo(scaleX, 69.25 / 74.25, 1e-8)
      assert.equal(scaleY, scaleX)
      assert.closeTo(unitsToMm(x), leftPage ? 5 : 0, 1e-8)
      assert.closeTo(unitsToMm(y), 2.071, 0.001)
      assert.closeTo(unitsToMm(y + PAGE_H * scaleY), 100, 1e-8)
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
    assert.closeTo(mmToUnits(SAFE_MARGIN_MM), SAFE_MARGIN, 1e-10)
    assert.closeTo(unitsToPt(mmToUnits(25.4)), 72, 1e-10)
    assert.closeTo(PT_PER_UNIT, MM_PER_UNIT * (72 / 25.4), 1e-10)
    assert.closeTo(unitsToPt(ptToUnits(26)), 26, 1e-10)
  })

  test('formats panel and element dimensions in millimetres', ({ assert }) => {
    assert.equal(PANEL_SIZE_LABEL, '74 × 105 mm')
    assert.equal(formatMmSize(PAGE_W, PAGE_H), '74 × 105 mm')
    assert.equal(formatElementSize('line', mmToUnits(50), 0), '50 mm')
    assert.equal(formatElementSize('rect', mmToUnits(40), mmToUnits(30)), '40 × 30 mm')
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
})
