import type { Context } from 'konva/lib/Context'
import type { Shape } from 'konva/lib/Shape'
import {
  NO_PAINT,
  isFillableShapeElement,
  type CircleElement,
  type FillableShapeElement,
  type LineElement,
  type PatternElement,
  type PatternKind,
  type RectElement,
  type ShapeKind,
  type ZineElement,
  type ZineElementDraft,
} from '../types/zine.js'
import { PAGE_H, PAGE_W, mmToUnits } from './zine_layout.js'

// Everything here is shared by the canvas, the thumbnails, the sheet, the PDF and the
// layout previews, so a shape looks the same wherever it is drawn.

export const SHAPE_INK = '#0b0a09'

// Soft greys for the pages people print and write on: in black and white they come
// out light, and handwriting reads over them.
export const RULE_GREY = '#b8b3aa'
export const FAINT_GREY = '#dedad2'
export const DOT_GREY = '#9c968b'
export const GRID_GREY = '#d6d2ca'

export const DEFAULT_STROKE_WIDTH = mmToUnits(0.5)

export type ShapeImageSource = HTMLImageElement | HTMLCanvasElement

export function hasPaint(paint: string | undefined): paint is string {
  return Boolean(paint) && paint !== NO_PAINT
}

export function hasShapeFill(element: Pick<FillableShapeElement, 'fill' | 'fillImage'>): boolean {
  return hasPaint(element.fill) || Boolean(element.fillImage?.src)
}

// Centered "cover" box: fills the shape completely while keeping the image's aspect ratio.
export function getCoverImageBox(
  imageWidth: number,
  imageHeight: number,
  boxWidth: number,
  boxHeight: number
) {
  if (imageWidth <= 0 || imageHeight <= 0 || boxWidth <= 0 || boxHeight <= 0) {
    return { x: 0, y: 0, width: boxWidth, height: boxHeight }
  }

  const scale = Math.max(boxWidth / imageWidth, boxHeight / imageHeight)
  const width = imageWidth * scale
  const height = imageHeight * scale

  return {
    x: (boxWidth - width) / 2,
    y: (boxHeight - height) / 2,
    width,
    height,
  }
}

export function isPointInFillableShape(
  element: Pick<FillableShapeElement, 'type' | 'x' | 'y' | 'width' | 'height' | 'rotation'>,
  pageX: number,
  pageY: number
): boolean {
  if (element.width <= 0 || element.height <= 0) return false

  const dx = pageX - element.x
  const dy = pageY - element.y
  const radians = (-element.rotation * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const localX = dx * cos - dy * sin
  const localY = dx * sin + dy * cos

  if (element.type === 'rect') {
    return localX >= 0 && localX <= element.width && localY >= 0 && localY <= element.height
  }

  const rx = element.width / 2
  const ry = element.height / 2
  const nx = (localX - rx) / rx
  const ny = (localY - ry) / ry

  return nx * nx + ny * ny <= 1
}

export function findFillableShapeAtPoint(
  elements: ZineElement[],
  pageX: number,
  pageY: number
): FillableShapeElement | null {
  for (let index = elements.length - 1; index >= 0; index--) {
    const element = elements[index]
    if (!isFillableShapeElement(element)) continue
    if (isPointInFillableShape(element, pageX, pageY)) return element
  }

  return null
}

// What "+ Shape" adds: centred on the page, an ink outline with no fill.
export function createShapeDraft(kind: ShapeKind, stroke = SHAPE_INK): ZineElementDraft {
  const base = { rotation: 0, opacity: 1, stroke, strokeWidth: DEFAULT_STROKE_WIDTH }

  if (kind === 'line') {
    const length = mmToUnits(50)
    return {
      ...base,
      type: 'line',
      x: (PAGE_W - length) / 2,
      y: PAGE_H / 2,
      width: length,
      height: 0,
    }
  }

  const width = mmToUnits(kind === 'rect' ? 40 : 30)
  const height = mmToUnits(30)

  return {
    ...base,
    type: kind,
    fill: NO_PAINT,
    x: (PAGE_W - width) / 2,
    y: (PAGE_H - height) / 2,
    width,
    height,
  }
}

// ── Lines ───────────────────────────────────────────────────────────────────

export function getLineDash(
  element: Pick<LineElement, 'dash' | 'strokeWidth'>
): number[] | undefined {
  if (element.dash === 'dotted') return [0, element.strokeWidth * 2]
  if (element.dash === 'dashed') {
    return [
      Math.max(element.strokeWidth * 4, mmToUnits(1.6)),
      Math.max(element.strokeWidth * 3, mmToUnits(1.2)),
    ]
  }

  return undefined
}

// ── Patterns ────────────────────────────────────────────────────────────────

export const PATTERN_PRESETS: Record<
  PatternKind,
  Pick<PatternElement, 'spacing' | 'stroke' | 'strokeWidth'>
> = {
  'lined': { spacing: mmToUnits(7), stroke: RULE_GREY, strokeWidth: mmToUnits(0.3) },
  'dot-grid': { spacing: mmToUnits(5), stroke: DOT_GREY, strokeWidth: mmToUnits(0.76) },
  'square-grid': { spacing: mmToUnits(5), stroke: GRID_GREY, strokeWidth: mmToUnits(0.22) },
}

export const MIN_PATTERN_SPACING = mmToUnits(2)

type PatternShape = Pick<PatternElement, 'pattern' | 'spacing' | 'width' | 'height'>

export type PatternGeometry = {
  // [x1, y1, x2, y2], in the block's own coordinates.
  lines: Array<[number, number, number, number]>
  // [cx, cy]
  dots: Array<[number, number]>
}

// The marks of one axis: as many as fit, centred in the block.
function marksAlong(size: number, spacing: number) {
  const gaps = Math.floor(size / spacing + 1e-6)
  const offset = (size - gaps * spacing) / 2
  return Array.from({ length: gaps + 1 }, (_, index) => offset + index * spacing)
}

export function getPatternGeometry(element: PatternShape): PatternGeometry {
  const width = Math.abs(element.width)
  const height = Math.abs(element.height)
  const spacing = Math.max(element.spacing, MIN_PATTERN_SPACING)
  const geometry: PatternGeometry = { lines: [], dots: [] }

  if (!width || !height) return geometry

  const rows = marksAlong(height, spacing)

  if (element.pattern === 'lined') {
    geometry.lines = rows.map((y) => [0, y, width, y])
    return geometry
  }

  const columns = marksAlong(width, spacing)

  if (element.pattern === 'dot-grid') {
    geometry.dots = rows.flatMap((y) => columns.map((x): [number, number] => [x, y]))
    return geometry
  }

  // Graph paper runs to the edges of its block, like a piece cut from a sheet, so a
  // block smaller than one square still shows a cross instead of nothing.
  geometry.lines = [
    ...columns.map((x): [number, number, number, number] => [x, 0, x, height]),
    ...rows.map((y): [number, number, number, number] => [0, y, width, y]),
  ]

  return geometry
}

// ── Konva nodes ─────────────────────────────────────────────────────────────

type NodeBox = Pick<RectElement, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'opacity'>

function boxConfig(element: NodeBox) {
  return {
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
    rotation: element.rotation,
    opacity: element.opacity,
  }
}

// With no fill, the fill is switched off rather than made transparent: Konva would
// still count the inside of the shape as hit, and an empty frame would catch every
// click meant for what lies under it.
function paintConfig(element: FillableShapeElement, fillImageSource?: ShapeImageSource) {
  const hasImageFill = Boolean(element.fillImage?.src)
  const filled = hasPaint(element.fill)
  const stroked = hasPaint(element.stroke)

  return {
    fill: hasImageFill ? undefined : filled ? element.fill : undefined,
    fillEnabled: hasImageFill || filled,
    fillImageSource,
    stroke: stroked ? element.stroke : undefined,
    strokeEnabled: stroked,
    strokeWidth: element.strokeWidth,
  }
}

function traceRectPath(context: Context, width: number, height: number) {
  context.beginPath()
  context.rect(0, 0, width, height)
  context.closePath()
}

function traceEllipsePath(context: Context, width: number, height: number) {
  context.beginPath()
  context.ellipse(
    width / 2,
    height / 2,
    Math.abs(width / 2),
    Math.abs(height / 2),
    0,
    0,
    Math.PI * 2
  )
  context.closePath()
}

function getImageSourceDimensions(source: ShapeImageSource) {
  if ('naturalWidth' in source) {
    return {
      width: source.naturalWidth || source.width,
      height: source.naturalHeight || source.height,
    }
  }

  return { width: source.width, height: source.height }
}

function drawFilledShape(
  context: Context,
  shape: Shape,
  tracePath: (context: Context, width: number, height: number) => void
) {
  const width = shape.width()
  const height = shape.height()
  const image = shape.getAttr('fillImageSource') as ShapeImageSource | undefined

  if (image) {
    const dims = getImageSourceDimensions(image)
    const cover = getCoverImageBox(dims.width, dims.height, width, height)

    context.save()
    tracePath(context, width, height)
    context.clip()
    context.drawImage(image, cover.x, cover.y, cover.width, cover.height)
    context.restore()

    if (shape.hasStroke()) {
      tracePath(context, width, height)
      context.strokeShape(shape)
    }

    return
  }

  tracePath(context, width, height)
  context.fillStrokeShape(shape)
}

function drawRect(context: Context, shape: Shape) {
  drawFilledShape(context, shape, traceRectPath)
}

function hitRect(context: Context, shape: Shape) {
  traceRectPath(context, shape.width(), shape.height())
  context.fillStrokeShape(shape)
}

function drawEllipse(context: Context, shape: Shape) {
  drawFilledShape(context, shape, traceEllipsePath)
}

function hitEllipse(context: Context, shape: Shape) {
  traceEllipsePath(context, shape.width(), shape.height())
  context.fillStrokeShape(shape)
}

export function rectNodeConfig(element: RectElement, fillImageSource?: ShapeImageSource) {
  return {
    ...boxConfig(element),
    ...paintConfig(element, fillImageSource),
    sceneFunc: drawRect,
    hitFunc: hitRect,
  }
}

// A Konva.Shape rather than a Konva.Ellipse: the ellipse is drawn inside its box, so it
// moves, rotates and resizes from the top-left corner like every other element.
export function circleNodeConfig(element: CircleElement, fillImageSource?: ShapeImageSource) {
  return {
    ...boxConfig(element),
    ...paintConfig(element, fillImageSource),
    sceneFunc: drawEllipse,
    hitFunc: hitEllipse,
  }
}

function drawLine(context: Context, shape: Shape) {
  const y = shape.height() / 2

  context.beginPath()
  context.moveTo(0, y)
  context.lineTo(shape.width(), y)
  context.strokeShape(shape)
}

// A line is drawn through the middle of a box as tall as `band` (at least its stroke),
// centred on the line with offsetY, so it still starts at x/y and turns around that
// point. The editor passes a band of a few pixels: Konva won't resize or rotate a box
// under a pixel tall, which is all a 0.1 mm line would give it.
export function lineNodeConfig(element: LineElement, band = 0) {
  const height = Math.max(band, element.strokeWidth)

  return {
    x: element.x,
    y: element.y,
    width: element.width,
    height,
    offsetY: height / 2,
    rotation: element.rotation,
    opacity: element.opacity,
    stroke: element.stroke,
    strokeWidth: element.strokeWidth,
    dash: getLineDash(element),
    lineCap: element.dash === 'dotted' ? ('round' as const) : ('butt' as const),
    sceneFunc: drawLine,
  }
}

// The geometry is worked out at draw time from the node itself, so the marks keep
// their spacing while the block is being resized.
function drawPattern(context: Context, shape: Shape) {
  const geometry = getPatternGeometry({
    pattern: shape.getAttr('patternKind'),
    spacing: shape.getAttr('patternSpacing'),
    width: shape.width(),
    height: shape.height(),
  })
  const radius = shape.strokeWidth() / 2

  context.beginPath()

  for (const [x1, y1, x2, y2] of geometry.lines) {
    context.moveTo(x1, y1)
    context.lineTo(x2, y2)
  }

  for (const [cx, cy] of geometry.dots) {
    context.moveTo(cx + radius, cy)
    context.arc(cx, cy, radius, 0, Math.PI * 2)
  }

  context.fillStrokeShape(shape)
}

// The whole block takes the pointer, not only its thin marks.
function hitPatternBox(context: Context, shape: Shape) {
  context.beginPath()
  context.rect(0, 0, shape.width(), shape.height())
  context.closePath()
  context.fillShape(shape)
}

export function patternNodeConfig(element: PatternElement) {
  const dots = element.pattern === 'dot-grid'

  return {
    ...boxConfig(element),
    patternKind: element.pattern,
    patternSpacing: element.spacing,
    fill: dots ? element.stroke : undefined,
    stroke: dots ? undefined : element.stroke,
    strokeWidth: element.strokeWidth,
    sceneFunc: drawPattern,
    hitFunc: hitPatternBox,
  }
}
