import type { AllowedAssetMimeType } from '#values/zine_limits'

export type ZinePageId = 'front-cover' | 'p1' | 'p2' | 'p3' | 'p4' | 'p5' | 'p6' | 'back-cover'

export type ZinePageStyle = {
  backgroundColor: string
  texture: 'none' | 'paper-grain' | 'newsprint' | 'kraft'
}

export type ZineImageFilter = 'none' | 'bw' | 'high-contrast' | 'halftone' | 'risograph'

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

export type ZineDocumentTextElement = ZineBaseDocumentElement & {
  type: 'text'
  text: string
  fontFamily: string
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

export type ZineDocumentShapeElement = ZineBaseDocumentElement & {
  type: 'rect' | 'circle'
  fill: string
  fillImage?: ZineShapeImageFill
  stroke: string
  strokeWidth: number
}

export type ZineDocumentLineElement = ZineBaseDocumentElement & {
  type: 'line'
  stroke: string
  strokeWidth: number
  dash?: 'dashed' | 'dotted'
}

export type ZineDocumentPatternElement = ZineBaseDocumentElement & {
  type: 'pattern'
  pattern: 'lined' | 'dot-grid' | 'square-grid'
  spacing: number
  stroke: string
  strokeWidth: number
}

export type ZineDocumentElement =
  | ZineDocumentTextElement
  | ZineDocumentImageElement
  | ZineDocumentShapeElement
  | ZineDocumentLineElement
  | ZineDocumentPatternElement

export type ZineDocumentPage = {
  id: ZinePageId
  style: ZinePageStyle
  elements: ZineDocumentElement[]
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

export type ZineDocumentV1 = {
  schemaVersion: 1
  format: 'mini-8'
  paperSize: 'a4'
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
  pages: ZineDocumentPage[]
  assets: Record<string, ZineAssetRecord>
}
