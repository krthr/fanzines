import {
  ALLOWED_ASSET_MIME_TYPES,
  ASSET_EXT_TO_MIME,
  type AllowedAssetMimeType,
} from './image_mime.js'

export const FANZINE_SCHEMA_VERSION = 1 as const

export const ZINE_FORMATS = ['mini-8'] as const
export type ZineFormat = (typeof ZINE_FORMATS)[number]

export const ZINE_PAPER_SIZES = ['a4'] as const
export type ZinePaperSize = (typeof ZINE_PAPER_SIZES)[number]

export const ZINE_PAGE_IDS = [
  'front-cover',
  'p1',
  'p2',
  'p3',
  'p4',
  'p5',
  'p6',
  'back-cover',
] as const
export type ZinePageId = (typeof ZINE_PAGE_IDS)[number]

export const ZINE_PAGE_TEXTURES = ['none', 'paper-grain', 'newsprint', 'kraft'] as const
export type ZinePageTexture = (typeof ZINE_PAGE_TEXTURES)[number]

export const ZINE_IMAGE_FILTERS = ['none', 'bw', 'high-contrast', 'halftone', 'risograph'] as const
export type ZineImageFilter = (typeof ZINE_IMAGE_FILTERS)[number]

export const ZINE_PATTERN_KINDS = ['lined', 'dot-grid', 'square-grid'] as const
export type ZinePatternKind = (typeof ZINE_PATTERN_KINDS)[number]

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

export const DEFAULT_ZINE_PAGE_STYLE: ZinePageStyle = {
  backgroundColor: '#ffffff',
  texture: 'none',
}
export const DEFAULT_ZINE_RISOGRAPH_COLOR = '#d22f3c'
export const ZINE_NO_PAINT = 'transparent'

export const ZINE_A4_W_MM = 297
export const ZINE_A4_H_MM = 210
export const ZINE_PAGE_W = 1000
export const ZINE_PAGE_H = ZINE_PAGE_W * (ZINE_A4_H_MM / 2 / (ZINE_A4_W_MM / 4))
export const ZINE_PAGE_UNITS_TOLERANCE = 1

export const ZINE_ASSET_REF_PREFIX = 'asset://'
export const ZINE_ASSET_REF_PATTERN = /^asset:\/\/([0-9a-f]{64})$/
export const ZINE_ASSET_PATH_PATTERN = /^assets\/([0-9a-f]{64})\.(png|jpg|jpeg|webp|gif|avif)$/

export const MAX_ZINE_TITLE_LENGTH = 200
export const MAX_ZINE_LOCALE_LENGTH = 10
export const MAX_ZINE_ELEMENT_ID_LENGTH = 128
export const MAX_ZINE_FONT_FAMILY_LENGTH = 120
export const MAX_ZINE_TEXT_LENGTH = 50_000
export const MAX_ZINE_FILENAME_LENGTH = 255
export const MAX_ZINE_ELEMENT_COORD = 100_000
export const MAX_ZINE_ELEMENT_SIZE = 20_000
export const MAX_ZINE_PATTERN_SIZE = 5_000
export const MAX_ZINE_PATTERN_SPACING = 5_000
export const MAX_ZINE_FONT_SIZE = 2_000
export const MAX_ZINE_LINE_HEIGHT = 20
export const MAX_ZINE_STROKE_WIDTH = 1_000
export const MAX_ZINE_DOCUMENT_ELEMENT_COUNT = 1000

const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/

const ZINE_FORMAT_SET = new Set<string>(ZINE_FORMATS)
const ZINE_PAPER_SIZE_SET = new Set<string>(ZINE_PAPER_SIZES)
const PAGE_ID_SET = new Set<string>(ZINE_PAGE_IDS)
const PAGE_TEXTURE_SET = new Set<string>(ZINE_PAGE_TEXTURES)
const IMAGE_FILTER_SET = new Set<string>(ZINE_IMAGE_FILTERS)
const PATTERN_KIND_SET = new Set<string>(ZINE_PATTERN_KINDS)
const ALLOWED_MIME_SET = new Set<string>(ALLOWED_ASSET_MIME_TYPES)

export type ZineDocumentErrorCode =
  | 'UNSUPPORTED_VERSION'
  | 'UNSUPPORTED_FORMAT'
  | 'INVALID_DOCUMENT'
  | 'INVALID_ASSET'

export class ZineDocumentParseError extends Error {
  readonly code: ZineDocumentErrorCode

  constructor(code: ZineDocumentErrorCode, message: string) {
    super(message)
    this.name = 'ZineDocumentParseError'
    this.code = code
  }
}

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

export function formatAssetRef(assetId: string): string {
  return `${ZINE_ASSET_REF_PREFIX}${assetId}`
}

export function parseAssetRef(src: string): string | null {
  const match = ZINE_ASSET_REF_PATTERN.exec(src)
  return match ? match[1] : null
}

export function sanitizeBasename(rawName?: unknown): string | undefined {
  if (typeof rawName !== 'string' || !rawName) {
    return undefined
  }

  const base = rawName.split(/[\\/]/).pop()?.trim() ?? ''
  if (!base) {
    return undefined
  }

  let cleaned = ''
  for (let i = 0; i < base.length && cleaned.length < MAX_ZINE_FILENAME_LENGTH; i++) {
    const code = base.charCodeAt(i)
    if (code >= 0x20 && code !== 0x7f) {
      cleaned += base[i]
    }
  }
  return cleaned || undefined
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isPositiveNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0
}

function isNonNegativeNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0
}

function parseHex(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  if (!HEX_COLOR_PATTERN.test(trimmed)) {
    return null
  }
  if (trimmed.length === 4) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toLowerCase()
  }
  return trimmed.toLowerCase()
}

function parsePaint(value: unknown, allowTransparent: boolean): string | null {
  if (typeof value !== 'string') {
    return null
  }
  if (allowTransparent && value === ZINE_NO_PAINT) {
    return ZINE_NO_PAINT
  }
  return parseHex(value)
}

function requireAssetRef(src: unknown): string {
  if (typeof src !== 'string') {
    throw new ZineDocumentParseError('INVALID_DOCUMENT', 'Image src must be a string')
  }
  const assetId = parseAssetRef(src)
  if (!assetId) {
    throw new ZineDocumentParseError(
      'INVALID_DOCUMENT',
      'Image src must be an asset://<sha256> reference'
    )
  }
  return assetId
}

function parsePageStyle(
  rawStyle: unknown,
  pageId: ZinePageId,
  onWarning?: (warning: ZineDocumentWarning) => void
): ZinePageStyle {
  if (rawStyle === undefined) {
    return { ...DEFAULT_ZINE_PAGE_STYLE }
  }
  if (!isPlainRecord(rawStyle)) {
    throw new ZineDocumentParseError('INVALID_DOCUMENT', `Invalid page style on ${pageId}`)
  }

  const backgroundColor =
    rawStyle.backgroundColor === undefined
      ? DEFAULT_ZINE_PAGE_STYLE.backgroundColor
      : parseHex(rawStyle.backgroundColor)
  if (!backgroundColor) {
    throw new ZineDocumentParseError('INVALID_DOCUMENT', `Invalid backgroundColor on ${pageId}`)
  }

  let texture: ZinePageTexture = DEFAULT_ZINE_PAGE_STYLE.texture
  if (rawStyle.texture !== undefined) {
    if (typeof rawStyle.texture !== 'string') {
      throw new ZineDocumentParseError('INVALID_DOCUMENT', `Invalid texture on ${pageId}`)
    }
    if (PAGE_TEXTURE_SET.has(rawStyle.texture)) {
      texture = rawStyle.texture as ZinePageTexture
    } else {
      onWarning?.({ code: 'UNKNOWN_TEXTURE', value: rawStyle.texture })
    }
  }

  return { backgroundColor, texture }
}

function parseOptionalFilter(
  rawFilter: unknown,
  onWarning?: (warning: ZineDocumentWarning) => void
): ZineImageFilter | undefined {
  if (rawFilter === undefined) {
    return undefined
  }
  if (typeof rawFilter !== 'string') {
    throw new ZineDocumentParseError('INVALID_DOCUMENT', 'Invalid image filter')
  }
  if (IMAGE_FILTER_SET.has(rawFilter)) {
    return rawFilter as ZineImageFilter
  }

  onWarning?.({ code: 'UNKNOWN_FILTER', value: rawFilter })
  return 'none'
}

function parseOptionalRisographColor(rawColor: unknown): string | undefined {
  if (rawColor === undefined) {
    return undefined
  }
  if (typeof rawColor !== 'string') {
    throw new ZineDocumentParseError('INVALID_DOCUMENT', 'Invalid risographColor')
  }
  return parseHex(rawColor) ?? DEFAULT_ZINE_RISOGRAPH_COLOR
}

function parseShapeImageFill(
  raw: unknown,
  referencedAssetIds: Set<string>,
  onWarning?: (warning: ZineDocumentWarning) => void
): ZineShapeImageFill {
  if (!isPlainRecord(raw)) {
    throw new ZineDocumentParseError('INVALID_DOCUMENT', 'Shape fillImage must be an object')
  }

  const assetId = requireAssetRef(raw.src)
  referencedAssetIds.add(assetId)

  if (!isPositiveNumber(raw.naturalWidth) || !isPositiveNumber(raw.naturalHeight)) {
    throw new ZineDocumentParseError(
      'INVALID_DOCUMENT',
      'Shape fillImage dimensions must be positive numbers'
    )
  }

  const filter = parseOptionalFilter(raw.filter, onWarning)
  const risographColor = parseOptionalRisographColor(raw.risographColor)
  const fileName = sanitizeBasename(raw.fileName)

  return {
    src: formatAssetRef(assetId),
    naturalWidth: raw.naturalWidth,
    naturalHeight: raw.naturalHeight,
    ...(fileName ? { fileName } : {}),
    ...(filter ? { filter } : {}),
    ...(risographColor ? { risographColor } : {}),
  }
}

function parseElement<TFont extends string>(
  raw: unknown,
  referencedAssetIds: Set<string>,
  options: ParseZineDocumentOptions<TFont>
): ZineDocumentElement<TFont> {
  if (!isPlainRecord(raw)) {
    throw new ZineDocumentParseError('INVALID_DOCUMENT', 'Page element must be an object')
  }

  if (
    typeof raw.id !== 'string' ||
    raw.id.trim().length === 0 ||
    raw.id.length > MAX_ZINE_ELEMENT_ID_LENGTH
  ) {
    throw new ZineDocumentParseError('INVALID_DOCUMENT', 'Element id must be a non-empty string')
  }

  if (
    !isFiniteNumber(raw.x) ||
    !isFiniteNumber(raw.y) ||
    !isNonNegativeNumber(raw.width) ||
    !isNonNegativeNumber(raw.height) ||
    !isFiniteNumber(raw.rotation) ||
    !isFiniteNumber(raw.opacity) ||
    Math.abs(raw.x) > MAX_ZINE_ELEMENT_COORD ||
    Math.abs(raw.y) > MAX_ZINE_ELEMENT_COORD ||
    raw.width > MAX_ZINE_ELEMENT_SIZE ||
    raw.height > MAX_ZINE_ELEMENT_SIZE
  ) {
    throw new ZineDocumentParseError('INVALID_DOCUMENT', `Invalid geometry for element ${raw.id}`)
  }

  const base: ZineBaseDocumentElement = {
    id: raw.id,
    x: raw.x,
    y: raw.y,
    width: raw.width,
    height: raw.height,
    rotation: raw.rotation,
    opacity: Math.min(Math.max(raw.opacity, 0), 1),
  }

  switch (raw.type) {
    case 'text': {
      if (typeof raw.text !== 'string' || raw.text.length > MAX_ZINE_TEXT_LENGTH) {
        throw new ZineDocumentParseError('INVALID_DOCUMENT', `Invalid text content on ${raw.id}`)
      }
      if (
        typeof raw.fontFamily !== 'string' ||
        raw.fontFamily.trim().length === 0 ||
        raw.fontFamily.length > MAX_ZINE_FONT_FAMILY_LENGTH
      ) {
        throw new ZineDocumentParseError('INVALID_DOCUMENT', `Invalid fontFamily on ${raw.id}`)
      }
      if (
        !isPositiveNumber(raw.fontSize) ||
        raw.fontSize > MAX_ZINE_FONT_SIZE ||
        !isPositiveNumber(raw.lineHeight) ||
        raw.lineHeight > MAX_ZINE_LINE_HEIGHT
      ) {
        throw new ZineDocumentParseError('INVALID_DOCUMENT', `Invalid font metrics on ${raw.id}`)
      }
      if (raw.fontStyle !== 'normal' && raw.fontStyle !== 'bold' && raw.fontStyle !== 'italic') {
        throw new ZineDocumentParseError('INVALID_DOCUMENT', `Invalid fontStyle on ${raw.id}`)
      }
      if (raw.align !== 'left' && raw.align !== 'center' && raw.align !== 'right') {
        throw new ZineDocumentParseError('INVALID_DOCUMENT', `Invalid align on ${raw.id}`)
      }
      const fill = parsePaint(raw.fill, false)
      if (!fill) {
        throw new ZineDocumentParseError('INVALID_DOCUMENT', `Invalid text fill color on ${raw.id}`)
      }
      const trimmedFont = raw.fontFamily.trim()
      const fontFamily = options.resolveFontFamily
        ? options.resolveFontFamily(trimmedFont)
        : (trimmedFont as TFont)

      return {
        ...base,
        type: 'text',
        text: raw.text,
        fontFamily,
        fontSize: raw.fontSize,
        fontStyle: raw.fontStyle,
        fill,
        align: raw.align,
        lineHeight: raw.lineHeight,
      }
    }

    case 'image': {
      const assetId = requireAssetRef(raw.src)
      referencedAssetIds.add(assetId)

      if (!isPositiveNumber(raw.naturalWidth) || !isPositiveNumber(raw.naturalHeight)) {
        throw new ZineDocumentParseError(
          'INVALID_DOCUMENT',
          `Invalid image dimensions on ${raw.id}`
        )
      }

      const filter = parseOptionalFilter(raw.filter, options.onWarning)
      const risographColor = parseOptionalRisographColor(raw.risographColor)
      const fileName = sanitizeBasename(raw.fileName)

      return {
        ...base,
        type: 'image',
        src: formatAssetRef(assetId),
        naturalWidth: raw.naturalWidth,
        naturalHeight: raw.naturalHeight,
        ...(fileName ? { fileName } : {}),
        ...(filter ? { filter } : {}),
        ...(risographColor ? { risographColor } : {}),
      }
    }

    case 'rect':
    case 'circle': {
      const fill = parsePaint(raw.fill, true)
      const stroke = parsePaint(raw.stroke, true)
      if (
        !fill ||
        !stroke ||
        !isNonNegativeNumber(raw.strokeWidth) ||
        raw.strokeWidth > MAX_ZINE_STROKE_WIDTH
      ) {
        throw new ZineDocumentParseError('INVALID_DOCUMENT', `Invalid shape paint on ${raw.id}`)
      }

      const fillImage =
        raw.fillImage !== undefined
          ? parseShapeImageFill(raw.fillImage, referencedAssetIds, options.onWarning)
          : undefined

      if (raw.type === 'rect') {
        return {
          ...base,
          type: 'rect',
          fill,
          stroke,
          strokeWidth: raw.strokeWidth,
          ...(fillImage ? { fillImage } : {}),
        }
      }

      return {
        ...base,
        type: 'circle',
        fill,
        stroke,
        strokeWidth: raw.strokeWidth,
        ...(fillImage ? { fillImage } : {}),
      }
    }

    case 'line': {
      const stroke = parsePaint(raw.stroke, false)
      if (
        !stroke ||
        !isNonNegativeNumber(raw.strokeWidth) ||
        raw.strokeWidth > MAX_ZINE_STROKE_WIDTH
      ) {
        throw new ZineDocumentParseError('INVALID_DOCUMENT', `Invalid line stroke on ${raw.id}`)
      }

      let dash: 'dashed' | 'dotted' | undefined
      if (raw.dash !== undefined) {
        if (raw.dash === 'dashed' || raw.dash === 'dotted') {
          dash = raw.dash
        } else if (typeof raw.dash === 'string') {
          options.onWarning?.({ code: 'UNKNOWN_LINE_DASH', value: raw.dash })
        } else {
          throw new ZineDocumentParseError('INVALID_DOCUMENT', `Invalid line dash on ${raw.id}`)
        }
      }

      return {
        ...base,
        type: 'line',
        stroke,
        strokeWidth: raw.strokeWidth,
        ...(dash ? { dash } : {}),
      }
    }

    case 'pattern': {
      if (typeof raw.pattern !== 'string' || !PATTERN_KIND_SET.has(raw.pattern)) {
        throw new ZineDocumentParseError('INVALID_DOCUMENT', `Invalid pattern kind on ${raw.id}`)
      }
      if (base.width > MAX_ZINE_PATTERN_SIZE || base.height > MAX_ZINE_PATTERN_SIZE) {
        throw new ZineDocumentParseError(
          'INVALID_DOCUMENT',
          `Pattern dimensions exceed safe limit on ${raw.id}`
        )
      }
      const stroke = parsePaint(raw.stroke, false)
      if (
        !stroke ||
        !isPositiveNumber(raw.spacing) ||
        raw.spacing > MAX_ZINE_PATTERN_SPACING ||
        !isNonNegativeNumber(raw.strokeWidth) ||
        raw.strokeWidth > MAX_ZINE_STROKE_WIDTH
      ) {
        throw new ZineDocumentParseError(
          'INVALID_DOCUMENT',
          `Invalid pattern geometry on ${raw.id}`
        )
      }

      return {
        ...base,
        type: 'pattern',
        pattern: raw.pattern as ZinePatternKind,
        spacing: raw.spacing,
        stroke,
        strokeWidth: raw.strokeWidth,
      }
    }

    default:
      throw new ZineDocumentParseError(
        'INVALID_DOCUMENT',
        `Unsupported element type on ${raw.id}`
      )
  }
}

function parseAssetTable(rawAssets: unknown): Record<string, ZineAssetRecord> {
  if (rawAssets === undefined) {
    return {}
  }
  if (!isPlainRecord(rawAssets)) {
    throw new ZineDocumentParseError('INVALID_DOCUMENT', 'Zine assets must be an object')
  }

  const assets: Record<string, ZineAssetRecord> = {}
  for (const [key, rawRecord] of Object.entries(rawAssets)) {
    if (!Object.hasOwn(rawAssets, key)) continue
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    if (!SHA256_HEX_PATTERN.test(key) || !isPlainRecord(rawRecord)) {
      throw new ZineDocumentParseError('INVALID_DOCUMENT', `Invalid asset table entry: ${key}`)
    }
    if (rawRecord.id !== key || typeof rawRecord.path !== 'string') {
      throw new ZineDocumentParseError('INVALID_DOCUMENT', `Mismatched asset record for ${key}`)
    }
    const pathMatch = ZINE_ASSET_PATH_PATTERN.exec(rawRecord.path)
    if (!pathMatch || pathMatch[1] !== key) {
      throw new ZineDocumentParseError('INVALID_ASSET', `Invalid asset path for ${key}`)
    }
    if (typeof rawRecord.mimeType !== 'string' || !ALLOWED_MIME_SET.has(rawRecord.mimeType)) {
      throw new ZineDocumentParseError('INVALID_ASSET', `Unsupported asset MIME for ${key}`)
    }
    if (ASSET_EXT_TO_MIME[pathMatch[2]] !== rawRecord.mimeType) {
      throw new ZineDocumentParseError('INVALID_ASSET', `Asset extension/MIME mismatch for ${key}`)
    }
    if (!Number.isInteger(rawRecord.bytes) || (rawRecord.bytes as number) <= 0) {
      throw new ZineDocumentParseError('INVALID_ASSET', `Invalid asset byte size for ${key}`)
    }

    const fileName = sanitizeBasename(rawRecord.fileName)
    assets[key] = {
      id: key,
      path: rawRecord.path,
      mimeType: rawRecord.mimeType as AllowedAssetMimeType,
      bytes: rawRecord.bytes as number,
      ...(isPositiveNumber(rawRecord.naturalWidth) ? { naturalWidth: rawRecord.naturalWidth } : {}),
      ...(isPositiveNumber(rawRecord.naturalHeight)
        ? { naturalHeight: rawRecord.naturalHeight }
        : {}),
      ...(fileName ? { fileName } : {}),
    }
  }

  return assets
}

export function parseZineDocumentV1<TFont extends string = string>(
  raw: unknown,
  options: ParseZineDocumentOptions<TFont> = {}
): ParsedZineDocument<TFont> {
  if (!isPlainRecord(raw)) {
    throw new ZineDocumentParseError('INVALID_DOCUMENT', 'Zine document must be a JSON object')
  }

  const version = raw.schemaVersion
  if (!Number.isInteger(version) || (version as number) < 1) {
    throw new ZineDocumentParseError('INVALID_DOCUMENT', 'Unsupported zine schemaVersion')
  }
  if ((version as number) > FANZINE_SCHEMA_VERSION) {
    throw new ZineDocumentParseError(
      'UNSUPPORTED_VERSION',
      `Unsupported zine schemaVersion ${version}`
    )
  }

  const format = raw.format
  if (typeof format !== 'string' || !ZINE_FORMAT_SET.has(format)) {
    throw new ZineDocumentParseError('UNSUPPORTED_FORMAT', `Unsupported zine format: ${String(format)}`)
  }

  const paperSize = raw.paperSize
  if (typeof paperSize !== 'string' || !ZINE_PAPER_SIZE_SET.has(paperSize)) {
    throw new ZineDocumentParseError(
      'UNSUPPORTED_FORMAT',
      `Unsupported zine paperSize: ${String(paperSize)}`
    )
  }

  let pageUnits = { width: ZINE_PAGE_W, height: ZINE_PAGE_H }
  if (raw.pageUnits !== undefined) {
    if (
      !isPlainRecord(raw.pageUnits) ||
      !isPositiveNumber(raw.pageUnits.width) ||
      !isPositiveNumber(raw.pageUnits.height)
    ) {
      throw new ZineDocumentParseError('INVALID_DOCUMENT', 'Invalid pageUnits in zine document')
    }
    if (
      Math.abs(raw.pageUnits.width - ZINE_PAGE_W) > ZINE_PAGE_UNITS_TOLERANCE ||
      Math.abs(raw.pageUnits.height - ZINE_PAGE_H) > ZINE_PAGE_UNITS_TOLERANCE
    ) {
      throw new ZineDocumentParseError('UNSUPPORTED_FORMAT', 'Unsupported pageUnits dimensions')
    }
    pageUnits = { width: raw.pageUnits.width, height: raw.pageUnits.height }
  }

  const nowIso = new Date().toISOString()
  const rawMeta = isPlainRecord(raw.metadata) ? raw.metadata : {}
  const rawLocale = typeof rawMeta.locale === 'string' ? rawMeta.locale.trim() : ''
  const metadata: ZineDocumentV1<TFont>['metadata'] = {
    title:
      typeof rawMeta.title === 'string' ? rawMeta.title.trim().slice(0, MAX_ZINE_TITLE_LENGTH) : '',
    createdAt:
      typeof rawMeta.createdAt === 'string' && rawMeta.createdAt ? rawMeta.createdAt : nowIso,
    updatedAt:
      typeof rawMeta.updatedAt === 'string' && rawMeta.updatedAt ? rawMeta.updatedAt : nowIso,
    ...(rawLocale.length > 0 && rawLocale.length <= MAX_ZINE_LOCALE_LENGTH
      ? { locale: rawLocale }
      : {}),
  }

  const rawPrint = isPlainRecord(raw.print) ? raw.print : {}
  const print = {
    guides: typeof rawPrint.guides === 'boolean' ? rawPrint.guides : true,
    safeMargins: typeof rawPrint.safeMargins === 'boolean' ? rawPrint.safeMargins : true,
  }

  if (!Array.isArray(raw.pages)) {
    throw new ZineDocumentParseError('INVALID_DOCUMENT', 'Zine pages must be an array')
  }

  const maxElementCount = options.maxElementCount ?? MAX_ZINE_DOCUMENT_ELEMENT_COUNT
  const referencedAssetIds = new Set<string>()
  const parsedPagesById = new Map<ZinePageId, ZineDocumentPage<TFont>>()
  let totalElements = 0

  for (const rawPage of raw.pages) {
    if (!isPlainRecord(rawPage) || typeof rawPage.id !== 'string' || !PAGE_ID_SET.has(rawPage.id)) {
      throw new ZineDocumentParseError('INVALID_DOCUMENT', 'Invalid page id in zine document')
    }

    const pageId = rawPage.id as ZinePageId
    if (parsedPagesById.has(pageId)) {
      throw new ZineDocumentParseError('INVALID_DOCUMENT', `Duplicate page id ${pageId}`)
    }

    const style = parsePageStyle(rawPage.style, pageId, options.onWarning)
    if (!Array.isArray(rawPage.elements)) {
      throw new ZineDocumentParseError('INVALID_DOCUMENT', `Page ${pageId} elements must be an array`)
    }

    const elements: ZineDocumentElement<TFont>[] = []
    for (const rawElement of rawPage.elements) {
      totalElements += 1
      if (totalElements > maxElementCount) {
        throw new ZineDocumentParseError(
          'INVALID_DOCUMENT',
          `Document exceeds maximum of ${maxElementCount} elements`
        )
      }
      elements.push(parseElement(rawElement, referencedAssetIds, options))
    }

    parsedPagesById.set(pageId, { id: pageId, style, elements })
  }

  // Canonicalize pages in reading order, defaulting any omitted page to an empty default page.
  const pages: ZineDocumentPage<TFont>[] = ZINE_PAGE_IDS.map(
    (pageId) =>
      parsedPagesById.get(pageId) ?? {
        id: pageId,
        style: { ...DEFAULT_ZINE_PAGE_STYLE },
        elements: [],
      }
  )

  const filledPageCount = pages.filter(
    (page) =>
      page.elements.length > 0 ||
      page.style.backgroundColor !== DEFAULT_ZINE_PAGE_STYLE.backgroundColor ||
      page.style.texture !== DEFAULT_ZINE_PAGE_STYLE.texture
  ).length

  const assets = parseAssetTable(raw.assets)

  return {
    document: {
      schemaVersion: FANZINE_SCHEMA_VERSION,
      format: format as ZineFormat,
      paperSize: paperSize as ZinePaperSize,
      pageUnits,
      metadata,
      print,
      pages,
      assets,
    },
    referencedAssetIds,
    elementCount: totalElements,
    filledPageCount,
  }
}
