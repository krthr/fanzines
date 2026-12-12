import type { PageId } from '../types/zine.js'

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

// Insets in upright page units. Both rows meet at the tops of the pages.
// On the upside-down row the sheet's left edge is the page's right edge.
export function getSheetEdgeInsets(slot: ImpositionSlot) {
  const uprightColumn = slot.rotation === 180 ? 3 - slot.col : slot.col
  return {
    left: uprightColumn === 0 ? SAFE_MARGIN : 0,
    right: uprightColumn === 3 ? SAFE_MARGIN : 0,
    bottom: SAFE_MARGIN,
  }
}

// All eight pages use the same scale. The fore-edge and foot get 5 mm,
// leaving the remaining vertical space above the artwork in reading order.
export function getPrintArtworkTransform(pageId: PageId) {
  const scale = (PAGE_W - SAFE_MARGIN) / PAGE_W
  return {
    x: getPageSide(pageId) === 'left' ? SAFE_MARGIN : 0,
    y: PAGE_H * (1 - scale) - SAFE_MARGIN,
    scaleX: scale,
    scaleY: scale,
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
