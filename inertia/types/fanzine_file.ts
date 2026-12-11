import type { PageId, PageStyle, ZineDocumentMeta, ZineElement } from './zine.js'

export const FANZINE_CONTAINER_VERSION = 1 as const
export const FANZINE_SCHEMA_VERSION = 1 as const
export const FANZINE_MIME_TYPE = 'application/vnd.fanzines+zip' as const
export const FANZINE_EXTENSION = '.fanzine' as const
export const FANZINE_DEFAULT_FILENAME = 'fanzine.fanzine' as const

export const ZINE_FORMATS = ['mini-8'] as const
export type ZineFormat = (typeof ZINE_FORMATS)[number]

export const ZINE_PAPER_SIZES = ['a4'] as const
export type ZinePaperSize = (typeof ZINE_PAPER_SIZES)[number]

export const ALLOWED_ASSET_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
] as const

export type AllowedAssetMimeType = (typeof ALLOWED_ASSET_MIME_TYPES)[number]

export const MAX_FANZINE_ARCHIVE_BYTES = 100 * 1024 * 1024
export const MAX_FANZINE_UNCOMPRESSED_BYTES = 150 * 1024 * 1024
export const MAX_FANZINE_ENTRY_COUNT = 256
export const MAX_FANZINE_ASSET_BYTES = 30 * 1024 * 1024
export const MAX_FANZINE_JSON_BYTES = 2 * 1024 * 1024
export const MAX_FANZINE_PREVIEW_BYTES = 5 * 1024 * 1024
export const MAX_FANZINE_ELEMENT_COUNT = 1000

export type FanzineManifestV1 = {
  containerVersion: 1
  schemaVersion: 1
  type: typeof FANZINE_MIME_TYPE
  app: {
    name: 'fanzines.app'
  }
  entry: 'zine.json'
  preview: 'preview/cover.webp' | 'preview/cover.png' | null
  title: string
  format: ZineFormat
  paperSize: ZinePaperSize
  pageCount: number
  elementCount: number
  assetCount: number
  createdAt: string
  updatedAt: string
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

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

export type ZineDocumentElement = DistributiveOmit<ZineElement, 'pageId'>

export type ZineDocumentPage = {
  id: PageId
  style: PageStyle
  elements: ZineDocumentElement[]
}

export type ZineDocumentMetadata = {
  title: string
  createdAt: string
  updatedAt: string
  locale?: string
}

export type ZinePrintSettings = {
  guides: boolean
  safeMargins: boolean
}

export type ZineDocumentV1 = {
  schemaVersion: 1
  format: ZineFormat
  paperSize: ZinePaperSize
  pageUnits: {
    width: number
    height: number
  }
  metadata: ZineDocumentMetadata
  print: ZinePrintSettings
  pages: ZineDocumentPage[]
  assets: Record<string, ZineAssetRecord>
}

export type FanzineAssetData = {
  id: string
  path: string
  mimeType: AllowedAssetMimeType
  bytes: Uint8Array<ArrayBuffer>
}

export type FanzinePreviewData = {
  path: 'preview/cover.webp' | 'preview/cover.png'
  mimeType: 'image/webp' | 'image/png'
  bytes: Uint8Array<ArrayBuffer>
}

export type FanzineImportWarningCode =
  'UNKNOWN_FONT' | 'UNKNOWN_TEXTURE' | 'UNKNOWN_FILTER' | 'UNKNOWN_LINE_DASH'

export type FanzineImportWarning = {
  code: FanzineImportWarningCode
  value: string
}

export type FanzineFileErrorCode =
  | 'FILE_TOO_LARGE'
  | 'INVALID_ARCHIVE'
  | 'ARCHIVE_LIMIT_EXCEEDED'
  | 'UNSAFE_PATH'
  | 'MISSING_MANIFEST'
  | 'INVALID_MANIFEST'
  | 'UNSUPPORTED_VERSION'
  | 'UNSUPPORTED_FORMAT'
  | 'MISSING_DOCUMENT'
  | 'INVALID_DOCUMENT'
  | 'MISSING_ASSET'
  | 'INVALID_ASSET'

export type UnpackedFanzine = {
  manifest: FanzineManifestV1
  document: ZineDocumentV1
  assets: Map<string, FanzineAssetData>
  preview: FanzinePreviewData | null
  warnings: FanzineImportWarning[]
}

export type HydratedZineDocument = {
  elements: Record<string, ZineElement>
  pageElementIds: Record<PageId, string[]>
  pageStyles: Record<PageId, PageStyle>
  exportGuides: boolean
  exportSafeMargins: boolean
  documentMeta: ZineDocumentMeta
}
