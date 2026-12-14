import {
  hasPaint,
  isShapeElement,
  type ImageElement,
  type PageId,
  type ZineElement,
} from '../types/zine.js'

export const A4_W_MM = 297
export const A4_H_MM = 210

export const PANEL_W_MM = A4_W_MM / 4
export const PANEL_H_MM = A4_H_MM / 2

export const PAGE_W = 1000
export const PAGE_H = PAGE_W * (PANEL_H_MM / PANEL_W_MM)

// The store works in page units (PAGE_W = 1000). Everything shown to the user is in mm,
// and type sizes in points.
export const MM_PER_UNIT = PANEL_W_MM / PAGE_W
export const PT_PER_UNIT = MM_PER_UNIT * (72 / 25.4)

export const SAFE_MARGIN_MM = 5
export const SAFE_MARGIN = SAFE_MARGIN_MM / MM_PER_UNIT

export const PX_PER_MM = 96 / 25.4
export const EXPORT_DPI = 300
export const EXPORT_PIXEL_RATIO = EXPORT_DPI / 96

export type DigitalPdfLayout = 'pages' | 'spreads'
export type SocialCarouselAspect = '4:5' | '1:1' | '9:16'
export type SocialCarouselBackdrop = 'studio' | 'paper' | 'white'

export const PRINT_PDF_FILENAME = 'fanzine-a4.pdf'

export const DIGITAL_PDF_FILENAMES: Record<DigitalPdfLayout, string> = {
  pages: 'fanzine-digital.pdf',
  spreads: 'fanzine-digital-spreads.pdf',
}

export const SOCIAL_CAROUSEL_FILENAME = 'fanzine-carousel.zip'

export type ImpositionSlot = {
  col: number
  row: number
  rotation: 0 | 180
}

export const IMPOSITION_SLOTS: Record<PageId, ImpositionSlot> = {
  'p6': { col: 0, row: 0, rotation: 180 },
  'p5': { col: 1, row: 0, rotation: 180 },
  'p4': { col: 2, row: 0, rotation: 180 },
  'p3': { col: 3, row: 0, rotation: 180 },
  'back-cover': { col: 0, row: 1, rotation: 0 },
  'front-cover': { col: 1, row: 1, rotation: 0 },
  'p1': { col: 2, row: 1, rotation: 0 },
  'p2': { col: 3, row: 1, rotation: 0 },
}

export const IMPOSED_PAGE_IDS = Object.keys(IMPOSITION_SLOTS) as PageId[]

export function getImposedGroupTransform(slot: ImpositionSlot) {
  if (slot.rotation === 180) {
    return {
      x: (slot.col + 1) * PANEL_W_MM,
      y: PANEL_H_MM,
      rotation: 180 as const,
    }
  }

  return {
    x: slot.col * PANEL_W_MM,
    y: slot.row * PANEL_H_MM,
    rotation: 0 as const,
  }
}

export function clampToPage(value: number, max: number) {
  if (Number.isNaN(value)) return 0
  return Math.min(Math.max(value, -max), max * 2)
}

export function unitsToMm(units: number) {
  return units * MM_PER_UNIT
}

export function mmToUnits(mm: number) {
  return mm / MM_PER_UNIT
}

export function unitsToPt(units: number) {
  return units * PT_PER_UNIT
}

export function ptToUnits(pt: number) {
  return pt / PT_PER_UNIT
}

export type ElementBox = {
  x: number
  y: number
  width: number
  height: number
  rotation: number
}

// What an element covers on the page. Konva rotates the editor's elements around
// their top-left corner, so a rotated element's visible bounds are not its x/y box.
export function getRotatedBounds(box: ElementBox) {
  const radians = (box.rotation * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const xs = [0, box.width * cos, box.width * cos - box.height * sin, -box.height * sin]
  const ys = [0, box.width * sin, box.width * sin + box.height * cos, box.height * cos]

  return {
    left: box.x + Math.min(...xs),
    right: box.x + Math.max(...xs),
    top: box.y + Math.min(...ys),
    bottom: box.y + Math.max(...ys),
  }
}

export function formatMmSize(widthUnits: number, heightUnits: number) {
  return `${Math.round(unitsToMm(widthUnits))} × ${Math.round(unitsToMm(heightUnits))} mm`
}

// A line has a length and no height: "50 mm".
export function formatElementSize(type: string, widthUnits: number, heightUnits: number) {
  return type === 'line'
    ? `${Math.round(unitsToMm(widthUnits))} mm`
    : formatMmSize(widthUnits, heightUnits)
}

export const PANEL_SIZE_LABEL = formatMmSize(PAGE_W, PAGE_H)

// Reading order as spreads: pages that touch face each other in the folded zine.
// The covers have no facing page.
export const READING_SPREADS: ReadonlyArray<readonly [PageId | null, PageId | null]> = [
  [null, 'front-cover'],
  ['p1', 'p2'],
  ['p3', 'p4'],
  ['p5', 'p6'],
  ['back-cover', null],
]

export function getFacingPageId(pageId: PageId): PageId | null {
  for (const [left, right] of READING_SPREADS) {
    if (left === pageId) return right
    if (right === pageId) return left
  }

  return null
}

export function getPageSide(pageId: PageId): 'left' | 'right' {
  return READING_SPREADS.some(([left]) => left === pageId) ? 'left' : 'right'
}

export type HorizontalAlignment = 'left' | 'center' | 'right'
export type VerticalAlignment = 'top' | 'middle' | 'bottom'

const ALIGNMENT_EPSILON = 1
const HORIZONTAL_ALIGNMENTS: readonly HorizontalAlignment[] = ['left', 'center', 'right']
const VERTICAL_ALIGNMENTS: readonly VerticalAlignment[] = ['top', 'middle', 'bottom']

// Paper isn't cropped like a photo: "Fill" runs it edge to edge, and "Fit" keeps it
// inside the 5 mm safe margin, where the printer can't cut it off.
const PAPER_BOUNDS = {
  cover: { x: 0, y: 0, width: PAGE_W, height: PAGE_H },
  contain: {
    x: SAFE_MARGIN,
    y: SAFE_MARGIN,
    width: PAGE_W - SAFE_MARGIN * 2,
    height: PAGE_H - SAFE_MARGIN * 2,
  },
}

// What is painted, as rotated. A shape's border and a line's thickness reach half a
// stroke beyond the element's box, so snapping a thick line to the top of the page
// doesn't cut half of it off.
export function getPaintedBounds(element: ZineElement) {
  const half = isShapeElement(element) && hasPaint(element.stroke) ? element.strokeWidth / 2 : 0
  if (!half) return getRotatedBounds(element)

  const isLine = element.type === 'line'
  const left = isLine ? 0 : -half
  const top = -half
  const radians = (element.rotation * Math.PI) / 180

  return getRotatedBounds({
    x: element.x + left * Math.cos(radians) - top * Math.sin(radians),
    y: element.y + left * Math.sin(radians) + top * Math.cos(radians),
    width: element.width - left * 2,
    height: isLine ? half * 2 : element.height + half * 2,
    rotation: element.rotation,
  })
}

// Alignment places what is visible: the painted bounds. The result is the x (or y) of
// the element's origin, which sits `offset` away from the visible edge.
export function getAlignedElementX(element: ZineElement, alignment: HorizontalAlignment) {
  const bounds = getPaintedBounds(element)
  const width = bounds.right - bounds.left
  const offset = element.x - bounds.left

  if (alignment === 'left') return offset
  if (alignment === 'center') return (PAGE_W - width) / 2 + offset
  return PAGE_W - width + offset
}

export function getAlignedElementY(element: ZineElement, alignment: VerticalAlignment) {
  const bounds = getPaintedBounds(element)
  const height = bounds.bottom - bounds.top
  const offset = element.y - bounds.top

  if (alignment === 'top') return offset
  if (alignment === 'middle') return (PAGE_H - height) / 2 + offset
  return PAGE_H - height + offset
}

function isAlignedPosition(value: number, target: number) {
  return Math.abs(value - target) < ALIGNMENT_EPSILON
}

// An element as wide (or tall) as the page lands on the same spot for every alignment.
export function canAlignElementHorizontally(element: ZineElement) {
  return HORIZONTAL_ALIGNMENTS.some(
    (alignment) => !isAlignedPosition(element.x, getAlignedElementX(element, alignment))
  )
}

export function canAlignElementVertically(element: ZineElement) {
  return VERTICAL_ALIGNMENTS.some(
    (alignment) => !isAlignedPosition(element.y, getAlignedElementY(element, alignment))
  )
}

export function isElementHorizontallyAligned(element: ZineElement, alignment: HorizontalAlignment) {
  return (
    canAlignElementHorizontally(element) &&
    isAlignedPosition(element.x, getAlignedElementX(element, alignment))
  )
}

export function isElementVerticallyAligned(element: ZineElement, alignment: VerticalAlignment) {
  return (
    canAlignElementVertically(element) &&
    isAlignedPosition(element.y, getAlignedElementY(element, alignment))
  )
}

function centeredImageBounds(element: ImageElement, fit: 'contain' | 'cover') {
  const sourceWidth = element.naturalWidth || element.width
  const sourceHeight = element.naturalHeight || element.height
  const pick = fit === 'contain' ? Math.min : Math.max
  const scale = pick(PAGE_W / sourceWidth, PAGE_H / sourceHeight)
  const width = sourceWidth * scale
  const height = sourceHeight * scale

  return {
    x: (PAGE_W - width) / 2,
    y: (PAGE_H - height) / 2,
    width,
    height,
  }
}

export function getPageFitBounds(element: ZineElement, fit: 'contain' | 'cover') {
  if (element.type === 'image') return centeredImageBounds(element, fit)
  if (element.type === 'pattern') return PAPER_BOUNDS[fit]
  return null
}

// Photos and paper have "Fill" and "Fit".
export function canFitToPage(element: ZineElement) {
  return element.type === 'image' || element.type === 'pattern'
}
