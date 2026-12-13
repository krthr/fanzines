export type AllowedAssetMimeType =
  'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | 'image/avif'

export type ZineFormat = 'mini-8'

export type ZinePaperSize = 'a4'

export type ZinePageId = 'front-cover' | 'p1' | 'p2' | 'p3' | 'p4' | 'p5' | 'p6' | 'back-cover'

export type ZinePageTexture = 'none' | 'paper-grain' | 'newsprint' | 'kraft'

export type ZineImageFilter = 'none' | 'bw' | 'high-contrast' | 'halftone' | 'risograph'

export type ZinePatternKind = 'lined' | 'dot-grid' | 'square-grid'

export type ZinePageStyle = {
  backgroundColor: string
  texture: ZinePageTexture
}

export type ZineShapeImageFill = {
  src: string
  fileName?: string
  naturalWidth: number
  naturalHeight: number
  filter?: ZineImageFilter
  risographColor?: string
}

export type ZineBaseDocumentElement = {
  id: string
  x: number
  y: number
  width: number
  height: number
  rotation: number
  opacity: number
}

export type ZineDocumentTextElement<TFont extends string = string> = ZineBaseDocumentElement & {
  type: 'text'
  text: string
  fontFamily: TFont
  fontSize: number
  fontStyle: 'normal' | 'bold' | 'italic'
  fill: string
  align: 'left' | 'center' | 'right'
  lineHeight: number
}

export type ZineDocumentImageElement = ZineBaseDocumentElement & {
  type: 'image'
  src: string
  fileName?: string
  naturalWidth: number
  naturalHeight: number
  filter?: ZineImageFilter
  risographColor?: string
}

export type ZineDocumentRectElement = ZineBaseDocumentElement & {
  type: 'rect'
  fill: string
  fillImage?: ZineShapeImageFill
  stroke: string
  strokeWidth: number
}

export type ZineDocumentCircleElement = ZineBaseDocumentElement & {
  type: 'circle'
  fill: string
  fillImage?: ZineShapeImageFill
  stroke: string
  strokeWidth: number
}

export type ZineDocumentShapeElement = ZineDocumentRectElement | ZineDocumentCircleElement

export type ZineDocumentLineElement = ZineBaseDocumentElement & {
  type: 'line'
  stroke: string
  strokeWidth: number
  dash?: 'dashed' | 'dotted'
}

export type ZineDocumentPatternElement = ZineBaseDocumentElement & {
  type: 'pattern'
  pattern: ZinePatternKind
  spacing: number
  stroke: string
  strokeWidth: number
}

export type ZineDocumentElement<TFont extends string = string> =
  | ZineDocumentTextElement<TFont>
  | ZineDocumentImageElement
  | ZineDocumentShapeElement
  | ZineDocumentLineElement
  | ZineDocumentPatternElement

export type ZineDocumentPage<TFont extends string = string> = {
  id: ZinePageId
  style: ZinePageStyle
  elements: ZineDocumentElement<TFont>[]
}

export type ZineAssetRecord = {
  id: string
  path: string
  mimeType: AllowedAssetMimeType
  bytes: number
  naturalWidth?: number
  naturalHeight?: number
  fileName?: string
}

export type ZineDocumentV1<TFont extends string = string> = {
  schemaVersion: 1
  format: ZineFormat
  paperSize: ZinePaperSize
  pageUnits: {
    width: number
    height: number
  }
  metadata: {
    title: string
    createdAt: string
    updatedAt: string
    locale?: string
  }
  print: {
    guides: boolean
    safeMargins: boolean
  }
  pages: ZineDocumentPage<TFont>[]
  assets: Record<string, ZineAssetRecord>
}

export type ZineDocumentErrorCode =
  'UNSUPPORTED_VERSION' | 'UNSUPPORTED_FORMAT' | 'INVALID_DOCUMENT' | 'INVALID_ASSET'

export type ZineDocumentWarningCode = 'UNKNOWN_TEXTURE' | 'UNKNOWN_FILTER' | 'UNKNOWN_LINE_DASH'

export type ZineDocumentWarning = {
  code: ZineDocumentWarningCode
  value: string
}

export type ParseZineDocumentOptions<TFont extends string = string> = {
  maxElementCount?: number
  resolveFontFamily?: (trimmedFontFamily: string) => TFont
  onWarning?: (warning: ZineDocumentWarning) => void
}

export type ParsedZineDocument<TFont extends string = string> = {
  document: ZineDocumentV1<TFont>
  referencedAssetIds: Set<string>
  elementCount: number
  filledPageCount: number
}
