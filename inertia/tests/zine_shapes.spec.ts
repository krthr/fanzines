import { test } from '@japa/runner'
import type { Context } from 'konva/lib/Context'
import type { Shape } from 'konva/lib/Shape'
import {
  NO_PAINT,
  PATTERN_KINDS,
  type CircleElement,
  type LineElement,
  type PatternElement,
  type RectElement,
  type ZineElement,
} from '../types/zine.js'
import { PAGE_H, PAGE_W, mmToUnits, unitsToMm } from '../utils/zine_layout.js'
import {
  DEFAULT_STROKE_WIDTH,
  MIN_PATTERN_SPACING,
  PATTERN_PRESETS,
  SHAPE_INK,
  circleNodeConfig,
  createShapeDraft,
  findFillableShapeAtPoint,
  getCoverImageBox,
  getLineDash,
  getPatternGeometry,
  hasPaint,
  hasShapeFill,
  isPointInFillableShape,
  lineNodeConfig,
  patternNodeConfig,
  rectNodeConfig,
  type ShapeImageSource,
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

  test('detects color and image fills on fillable shapes', ({ assert }) => {
    assert.isFalse(hasShapeFill({ fill: NO_PAINT }))
    assert.isTrue(hasShapeFill({ fill: '#d25a36' }))
    assert.isTrue(
      hasShapeFill({
        fill: NO_PAINT,
        fillImage: { src: 'blob:photo', naturalWidth: 600, naturalHeight: 300 },
      })
    )
  })

  test('computes centered cover rectangles for image fills', ({ assert }) => {
    const landscapeInSquare = getCoverImageBox(600, 300, 100, 100)
    assert.closeTo(landscapeInSquare.x, -50, 1e-8)
    assert.closeTo(landscapeInSquare.y, 0, 1e-8)
    assert.closeTo(landscapeInSquare.width, 200, 1e-8)
    assert.closeTo(landscapeInSquare.height, 100, 1e-8)

    const portraitInWide = getCoverImageBox(300, 600, 200, 100)
    assert.closeTo(portraitInWide.x, 0, 1e-8)
    assert.closeTo(portraitInWide.y, -150, 1e-8)
    assert.closeTo(portraitInWide.width, 200, 1e-8)
    assert.closeTo(portraitInWide.height, 400, 1e-8)

    const zeroGuard = getCoverImageBox(0, 100, 80, 60)
    assert.deepEqual(zeroGuard, { x: 0, y: 0, width: 80, height: 60 })
  })

  test('hit-tests axis-aligned and rotated rectangles and circles in stacking order', ({
    assert,
  }) => {
    const rect: RectElement = {
      id: 'rect-1',
      pageId: 'p1',
      type: 'rect',
      x: 100,
      y: 100,
      width: 100,
      height: 50,
      rotation: 0,
      opacity: 1,
      fill: NO_PAINT,
      stroke: SHAPE_INK,
      strokeWidth: DEFAULT_STROKE_WIDTH,
    }
    const rotatedRect: RectElement = { ...rect, id: 'rect-rot', rotation: 90 }
    const circle: CircleElement = {
      id: 'circle-1',
      pageId: 'p1',
      type: 'circle',
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      rotation: 0,
      opacity: 1,
      fill: NO_PAINT,
      stroke: SHAPE_INK,
      strokeWidth: DEFAULT_STROKE_WIDTH,
    }
    const line: LineElement = {
      id: 'line-1',
      pageId: 'p1',
      type: 'line',
      x: 100,
      y: 120,
      width: 100,
      height: 0,
      rotation: 0,
      opacity: 1,
      stroke: SHAPE_INK,
      strokeWidth: DEFAULT_STROKE_WIDTH,
    }

    assert.isTrue(isPointInFillableShape(rect, 150, 125))
    assert.isFalse(isPointInFillableShape(rect, 210, 125))

    // Rotated 90° clockwise around (100, 100): occupies x in [50, 100], y in [100, 200].
    assert.isTrue(isPointInFillableShape(rotatedRect, 75, 160))
    assert.isFalse(isPointInFillableShape(rotatedRect, 150, 125))

    // Circle center is (150, 150) with radius 50; corner (105, 105) is outside the circle.
    assert.isTrue(isPointInFillableShape(circle, 150, 150))
    assert.isFalse(isPointInFillableShape(circle, 105, 105))

    const elements: ZineElement[] = [rect, circle, line]
    assert.equal(findFillableShapeAtPoint(elements, 150, 125)?.id, 'circle-1')
    assert.equal(findFillableShapeAtPoint(elements, 105, 105)?.id, 'rect-1')
    assert.isNull(findFillableShapeAtPoint(elements, 10, 10))
  })

  test('clips and cover-draws fillImageSource in rect and circle sceneFunc', ({ assert }) => {
    const fakeImage = { naturalWidth: 600, naturalHeight: 300, width: 600, height: 300 }
    const rect: RectElement = {
      id: 'r-img',
      pageId: 'p1',
      type: 'rect',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      rotation: 0,
      opacity: 1,
      fill: NO_PAINT,
      fillImage: { src: 'blob:photo', naturalWidth: 600, naturalHeight: 300 },
      stroke: SHAPE_INK,
      strokeWidth: DEFAULT_STROKE_WIDTH,
    }
    const config = rectNodeConfig(rect, fakeImage as unknown as ShapeImageSource)

    assert.isTrue(config.fillEnabled)
    assert.isUndefined(config.fill)
    assert.strictEqual(config.fillImageSource, fakeImage as unknown as ShapeImageSource)

    const calls: string[] = []
    let drawnArgs: unknown[] = []
    const fakeContext = {
      save: () => calls.push('save'),
      restore: () => calls.push('restore'),
      beginPath: () => calls.push('beginPath'),
      rect: () => calls.push('rect'),
      closePath: () => calls.push('closePath'),
      clip: () => calls.push('clip'),
      drawImage: (...args: unknown[]) => {
        calls.push('drawImage')
        drawnArgs = args
      },
      strokeShape: () => calls.push('strokeShape'),
      fillStrokeShape: () => calls.push('fillStrokeShape'),
    } as unknown as Context
    const fakeShape = {
      width: () => 100,
      height: () => 100,
      getAttr: (key: string) => (key === 'fillImageSource' ? fakeImage : undefined),
      hasStroke: () => true,
    } as unknown as Shape

    config.sceneFunc(fakeContext, fakeShape)

    assert.deepEqual(calls, [
      'save',
      'beginPath',
      'rect',
      'closePath',
      'clip',
      'drawImage',
      'restore',
      'beginPath',
      'rect',
      'closePath',
      'strokeShape',
    ])
    assert.deepEqual(drawnArgs, [fakeImage, -50, 0, 200, 100])

    const circle: CircleElement = { ...rect, id: 'c-img', type: 'circle', stroke: NO_PAINT }
    const circleConfig = circleNodeConfig(circle, fakeImage as unknown as ShapeImageSource)
    assert.isTrue(circleConfig.fillEnabled)
    assert.isFalse(circleConfig.strokeEnabled)
  })
})
