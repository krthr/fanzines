import { test } from '@japa/runner'
import {
  NO_PAINT,
  PATTERN_KINDS,
  type CircleElement,
  type LineElement,
  type PatternElement,
  type RectElement,
} from '../types/zine.js'
import { PAGE_H, PAGE_W, mmToUnits, unitsToMm } from '../utils/zine_layout.js'
import {
  DEFAULT_STROKE_WIDTH,
  MIN_PATTERN_SPACING,
  PATTERN_PRESETS,
  SHAPE_INK,
  circleNodeConfig,
  createShapeDraft,
  getLineDash,
  getPatternGeometry,
  hasPaint,
  lineNodeConfig,
  patternNodeConfig,
  rectNodeConfig,
} from '../utils/zine_shapes.js'

test.group('zineShapes', () => {
  test('distinguishes painted values from NO_PAINT and empty strings', ({ assert }) => {
    assert.isFalse(hasPaint(undefined))
    assert.isFalse(hasPaint(''))
    assert.isFalse(hasPaint(NO_PAINT))
    assert.isTrue(hasPaint(SHAPE_INK))
    assert.isTrue(hasPaint('#d25a36'))
  })

  test('creates centered drafts for rect, circle, and line', ({ assert }) => {
    const rect = createShapeDraft('rect')
    assert.equal(rect.type, 'rect')
    if (rect.type === 'rect') {
      assert.closeTo(unitsToMm(rect.width), 40, 1e-8)
      assert.closeTo(unitsToMm(rect.height), 30, 1e-8)
      assert.closeTo(rect.x + rect.width / 2, PAGE_W / 2, 1e-8)
      assert.closeTo(rect.y + rect.height / 2, PAGE_H / 2, 1e-8)
      assert.equal(rect.fill, NO_PAINT)
    }

    const line = createShapeDraft('line')
    assert.equal(line.type, 'line')
    if (line.type === 'line') {
      assert.closeTo(unitsToMm(line.width), 50, 1e-8)
      assert.equal(line.height, 0)
      assert.equal(line.strokeWidth, DEFAULT_STROKE_WIDTH)
    }
  })

  test('computes dash patterns for solid, dotted, and dashed lines', ({ assert }) => {
    assert.isUndefined(getLineDash({ dash: undefined, strokeWidth: DEFAULT_STROKE_WIDTH }))

    const strokeWidth = mmToUnits(0.6)
    assert.deepEqual(getLineDash({ dash: 'dotted', strokeWidth }), [0, strokeWidth * 2])

    const thinDash = getLineDash({ dash: 'dashed', strokeWidth: mmToUnits(0.2) })
    assert.isDefined(thinDash)
    assert.closeTo(thinDash![0], mmToUnits(1.6), 1e-8)
    assert.closeTo(thinDash![1], mmToUnits(1.2), 1e-8)
  })

  test('builds pattern geometry for lined, dot-grid, and square-grid paper', ({ assert }) => {
    assert.deepEqual(Object.keys(PATTERN_PRESETS).sort(), [...PATTERN_KINDS].sort())

    const lined = getPatternGeometry({
      pattern: 'lined',
      spacing: mmToUnits(7),
      width: mmToUnits(59.25),
      height: mmToUnits(84),
    })
    assert.lengthOf(lined.dots, 0)
    assert.lengthOf(lined.lines, 13)

    const dots = getPatternGeometry({
      pattern: 'dot-grid',
      spacing: mmToUnits(5),
      width: mmToUnits(55),
      height: mmToUnits(85),
    })
    assert.lengthOf(dots.lines, 0)
    assert.lengthOf(dots.dots, 12 * 18)

    const grid = getPatternGeometry({
      pattern: 'square-grid',
      spacing: mmToUnits(5),
      width: mmToUnits(10),
      height: mmToUnits(15),
    })
    assert.lengthOf(grid.lines, 7)

    const clamped = getPatternGeometry({
      pattern: 'lined',
      spacing: 0,
      width: -MIN_PATTERN_SPACING * 2,
      height: -MIN_PATTERN_SPACING * 2,
    })
    assert.lengthOf(clamped.lines, 3)
  })

  test('produces Konva node configs with accurate paint and line hit bands', ({ assert }) => {
    const rect: RectElement = {
      id: 'r1',
      pageId: 'p1',
      type: 'rect',
      x: 10,
      y: 20,
      width: 100,
      height: 50,
      rotation: 15,
      opacity: 0.8,
      fill: NO_PAINT,
      stroke: SHAPE_INK,
      strokeWidth: DEFAULT_STROKE_WIDTH,
    }
    const rectConfig = rectNodeConfig(rect)
    assert.isUndefined(rectConfig.fill)
    assert.isFalse(rectConfig.fillEnabled)
    assert.isTrue(rectConfig.strokeEnabled)

    const circle: CircleElement = {
      ...rect,
      id: 'c1',
      type: 'circle',
      fill: '#d25a36',
      stroke: NO_PAINT,
    }
    const circleConfig = circleNodeConfig(circle)
    assert.isTrue(circleConfig.fillEnabled)
    assert.isFalse(circleConfig.strokeEnabled)

    const line: LineElement = {
      id: 'l1',
      pageId: 'p1',
      type: 'line',
      x: 10,
      y: 20,
      width: 200,
      height: 0,
      rotation: 0,
      opacity: 1,
      stroke: SHAPE_INK,
      strokeWidth: 4,
      dash: 'dotted',
    }
    const lineConfig = lineNodeConfig(line, 20)
    assert.equal(lineConfig.height, 20)
    assert.equal(lineConfig.offsetY, 10)
    assert.equal(lineConfig.lineCap, 'round')

    const pattern: PatternElement = {
      id: 'pat1',
      pageId: 'p1',
      type: 'pattern',
      pattern: 'dot-grid',
      x: 0,
      y: 0,
      width: 500,
      height: 700,
      rotation: 0,
      opacity: 1,
      spacing: mmToUnits(5),
      stroke: '#9c968b',
      strokeWidth: mmToUnits(0.5),
    }
    const dotConfig = patternNodeConfig(pattern)
    assert.equal(dotConfig.fill, '#9c968b')
    assert.isUndefined(dotConfig.stroke)
  })
})
