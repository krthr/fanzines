export const PAGE_IDS = ['front-cover', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'back-cover'] as const

export type PageId = (typeof PAGE_IDS)[number]

// Inner pages are numbered 1 to 6; the covers have no number. The names of the pages
// are translated: see useZinePageLabels.
export function getPageNumber(pageId: PageId): number | null {
  return pageId === 'front-cover' || pageId === 'back-cover' ? null : PAGE_IDS.indexOf(pageId)
}

export const FONT_OPTIONS = [
  'Anton',
  'Archivo Black',
  'Syne',
  'Bangers',
  'Henny Penny',
  'Impact',
  'Playfair Display',
  'EB Garamond',
  'Newsreader',
  'Instrument Serif',
  'Georgia',
  'Special Elite',
  'IBM Plex Mono',
  'Syne Mono',
  'Courier New',
  'Coming Soon',
  'Caveat',
  'Permanent Marker',
  'Mountains of Christmas',
  'Outfit',
  'Space Grotesk',
  'Bricolage Grotesque',
  'Instrument Sans',
  'Work Sans',
  'Archivo',
  'Arial',
] as const

// The five swatches offered for text colour; the first is the default for new text.
// Any other '#rrggbb' can be picked as a custom colour.
export const TEXT_COLOR_OPTIONS = ['#0b0a09', '#ffffff', '#d25a36', '#e9ff5c', '#2f5bea'] as const

export const PAGE_TEXTURES = ['none', 'paper-grain', 'newsprint', 'kraft'] as const

export type PageTexture = (typeof PAGE_TEXTURES)[number]

export const IMAGE_FILTERS = ['none', 'bw', 'high-contrast', 'halftone', 'risograph'] as const

export type ImageFilter = (typeof IMAGE_FILTERS)[number]

// Classic risograph drum inks: red, blue, orange, green and black.
// Any custom '#rrggbb' can also be picked.
export const RISOGRAPH_COLORS = ['#d22f3c', '#1f57c3', '#ff6b2b', '#1b8a5a', '#0b0a09'] as const

export type RisographColor = (typeof RISOGRAPH_COLORS)[number]

export const DEFAULT_RISOGRAPH_COLOR: RisographColor = RISOGRAPH_COLORS[0]

export type PageStyle = {
  backgroundColor: string
  texture: PageTexture
}

export const DEFAULT_PAGE_STYLE: PageStyle = {
  backgroundColor: '#ffffff',
  texture: 'none',
}

// Paper-friendly swatches for page backgrounds: white, warm cream, newsprint,
// kraft, acid yellow and ink black. Any custom '#rrggbb' can also be picked.
export const PAGE_COLOR_OPTIONS = [
  '#ffffff',
  '#f4f0e8',
  '#ebe5d8',
  '#dfcfb8',
  '#e9ff5c',
  '#141210',
] as const

export type FontOption = (typeof FONT_OPTIONS)[number]

export type BaseElement = {
  id: string
  pageId: PageId
  x: number
  y: number
  width: number
  height: number
  rotation: number
  opacity: number
}

export type ImageElement = BaseElement & {
  type: 'image'
  src: string
  fileName?: string
  naturalWidth: number
  naturalHeight: number
  filter?: ImageFilter
  risographColor?: string
}

export type TextElement = BaseElement & {
  type: 'text'
  text: string
  fontFamily: FontOption
  fontSize: number
  fontStyle: 'normal' | 'bold' | 'italic'
  fill: string
  align: 'left' | 'center' | 'right'
  lineHeight: number
}

// A fill or stroke: '#rrggbb', or 'transparent' for none (an empty frame, a checkbox).
export type ShapePaint = string

export const NO_PAINT = 'transparent'

export function hasPaint(paint: string | undefined): paint is string {
  return Boolean(paint) && paint !== NO_PAINT
}

export type ShapeImageFill = {
  src: string
  fileName?: string
  naturalWidth: number
  naturalHeight: number
  filter?: ImageFilter
  risographColor?: string
}

// x/y is the top-left corner of the box the shape is drawn in, like every element.
export type RectElement = BaseElement & {
  type: 'rect'
  fill: ShapePaint
  fillImage?: ShapeImageFill
  stroke: ShapePaint
  // In page units.
  strokeWidth: number
}

export type CircleElement = BaseElement & {
  type: 'circle'
  fill: ShapePaint
  fillImage?: ShapeImageFill
  stroke: ShapePaint
  strokeWidth: number
}

// A straight line: x/y is where it starts, `width` its length and `rotation` its angle.
// It has no height of its own.
export type LineElement = BaseElement & {
  type: 'line'
  stroke: string
  strokeWidth: number
  dash?: 'dashed' | 'dotted'
}

export const PATTERN_KINDS = ['lined', 'dot-grid', 'square-grid'] as const

export type PatternKind = (typeof PATTERN_KINDS)[number]

// A block of ruled lines, dots or squares, drawn as one node however many marks it has.
// The marks keep their spacing when the block is resized: a bigger block has more of them.
export type PatternElement = BaseElement & {
  type: 'pattern'
  pattern: PatternKind
  // Distance between lines or dots, in page units.
  spacing: number
  stroke: string
  // The thickness of a line, or the diameter of a dot, in page units.
  strokeWidth: number
}

export type FillableShapeElement = RectElement | CircleElement

export type ShapeElement = FillableShapeElement | LineElement

export type ShapeKind = ShapeElement['type']

export const SHAPE_KINDS = ['rect', 'circle', 'line'] as const satisfies readonly ShapeKind[]

export type ZineElement = ImageElement | TextElement | ShapeElement | PatternElement

export type ZineElementType = ZineElement['type']

export function isFillableShapeElement(element: ZineElement): element is FillableShapeElement {
  return element.type === 'rect' || element.type === 'circle'
}

export function isShapeElement(element: ZineElement): element is ShapeElement {
  return isFillableShapeElement(element) || element.type === 'line'
}

export function getElementImageSrc(element?: ZineElement): string | null {
  if (!element) return null
  if (element.type === 'image') return element.src
  if (isFillableShapeElement(element) && element.fillImage) return element.fillImage.src
  return null
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

// An element before it is placed on a page: what a page layout produces.
export type ZineElementDraft = DistributiveOmit<ZineElement, 'id' | 'pageId'>

export type ZineDocumentMeta = {
  title: string
  createdAt: string | null
}

export type ZineState = {
  selectedPageId: PageId
  selectedElementId: string | null
  elements: Record<string, ZineElement>
  pageElementIds: Record<PageId, string[]>
  pageStyles: Record<PageId, PageStyle>
  previewGuides: boolean
  exportGuides: boolean
  exportSafeMargins: boolean
  documentMeta?: ZineDocumentMeta
}

export type ZineSnapshot = {
  elements: Record<string, ZineElement>
  pageElementIds: Record<PageId, string[]>
  pageStyles: Record<PageId, PageStyle>
  selectedPageId: PageId
  exportGuides: boolean
  exportSafeMargins: boolean
  documentMeta: ZineDocumentMeta
}

export type ImageBatchSkippedFile = {
  // Empty when the file has no name.
  fileName: string
  reason: 'browser-only' | 'not-image' | 'load-error' | 'no-page'
}

export type ImageBatchInsertResult = {
  importedCount: number
  skippedFiles: ImageBatchSkippedFile[]
  largeFileCount: number
  overflowCount: number
}
