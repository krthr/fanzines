import InvalidZinePayloadException from '#exceptions/invalid_zine_payload_exception'
import {
  ALLOWED_ASSET_MIME_TYPES,
  MAX_TITLE_LENGTH,
  MAX_ZINE_ELEMENT_COUNT,
  MAX_ZINE_JSON_BYTES,
  type AllowedAssetMimeType,
} from '#values/zine_limits'
import type {
  ZineAssetRecord,
  ZineDocumentElement,
  ZineDocumentPage,
  ZineDocumentV1,
  ZineImageFilter,
  ZinePageId,
  ZinePageStyle,
  ZineShapeImageFill,
} from '../../types/fanzine.js'

const PAGE_IDS: readonly ZinePageId[] = [
  'front-cover',
  'p1',
  'p2',
  'p3',
  'p4',
  'p5',
  'p6',
  'back-cover',
]
const PAGE_ID_SET = new Set<string>(PAGE_IDS)
const PAGE_TEXTURE_SET = new Set<string>(['none', 'paper-grain', 'newsprint', 'kraft'])
const IMAGE_FILTER_SET = new Set<string>(['none', 'bw', 'high-contrast', 'halftone', 'risograph'])
const PATTERN_KIND_SET = new Set<string>(['lined', 'dot-grid', 'square-grid'])
const ALLOWED_MIME_SET = new Set<string>(ALLOWED_ASSET_MIME_TYPES)
const EXT_TO_MIME: Record<string, AllowedAssetMimeType> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
}
const MIME_TO_EXT: Record<AllowedAssetMimeType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
}

const DEFAULT_PAGE_STYLE: ZinePageStyle = {
  backgroundColor: '#ffffff',
  texture: 'none',
}
const DEFAULT_RISOGRAPH_COLOR = '#d22f3c'
const NO_PAINT = 'transparent'
const A4_W_MM = 297
const A4_H_MM = 210
const PAGE_W = 1000
const PAGE_H = PAGE_W * (A4_H_MM / 2 / (A4_W_MM / 4))
const PAGE_UNITS_TOLERANCE = 1

const ASSET_REF_PATTERN = /^asset:\/\/([0-9a-f]{64})$/
const ASSET_PATH_PATTERN = /^assets\/([0-9a-f]{64})\.(png|jpg|jpeg|webp|gif|avif)$/
const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

const MAX_TEXT_LENGTH = 50_000
const MAX_FILENAME_LENGTH = 255
const MAX_ELEMENT_COORD = 100_000
const MAX_ELEMENT_SIZE = 20_000
const MAX_PATTERN_SIZE = 5_000
const MAX_PATTERN_SPACING = 5_000
const MAX_FONT_SIZE = 2_000
const MAX_LINE_HEIGHT = 20
const MAX_STROKE_WIDTH = 1_000

export default class FanzineDocument {
  readonly #value: ZineDocumentV1
  readonly #referencedAssetIds: readonly string[]
  readonly #elementCount: number
  readonly #filledPageCount: number

  private constructor(
    value: ZineDocumentV1,
    referencedAssetIds: string[],
    elementCount: number,
    filledPageCount: number
  ) {
    this.#value = value
    this.#referencedAssetIds = referencedAssetIds
    this.#elementCount = elementCount
    this.#filledPageCount = filledPageCount
  }

  static parse(input: unknown): FanzineDocument {
    let raw: unknown = input
    if (typeof input === 'string') {
      if (Buffer.byteLength(input, 'utf8') > MAX_ZINE_JSON_BYTES) {
        throw new InvalidZinePayloadException('Zine document exceeds maximum size')
      }
      try {
        raw = JSON.parse(input)
      } catch {
        throw new InvalidZinePayloadException('Zine document is not valid JSON')
      }
    } else if (input !== null && typeof input === 'object') {
      const encoded = JSON.stringify(input)
      if (Buffer.byteLength(encoded, 'utf8') > MAX_ZINE_JSON_BYTES) {
        throw new InvalidZinePayloadException('Zine document exceeds maximum size')
      }
    }

    if (!FanzineDocument.#isPlainRecord(raw)) {
      throw new InvalidZinePayloadException('Zine document must be a JSON object')
    }

    if (raw.schemaVersion !== 1) {
      throw new InvalidZinePayloadException('Unsupported zine schemaVersion')
    }

    if (raw.format !== 'mini-8') {
      throw new InvalidZinePayloadException('Unsupported zine format')
    }

    if (raw.paperSize !== 'a4') {
      throw new InvalidZinePayloadException('Unsupported zine paperSize')
    }

    let pageUnits = { width: PAGE_W, height: PAGE_H }
    if (raw.pageUnits !== undefined) {
      if (
        !FanzineDocument.#isPlainRecord(raw.pageUnits) ||
        !FanzineDocument.#isPositiveNumber(raw.pageUnits.width) ||
        !FanzineDocument.#isPositiveNumber(raw.pageUnits.height) ||
        Math.abs(raw.pageUnits.width - PAGE_W) > PAGE_UNITS_TOLERANCE ||
        Math.abs(raw.pageUnits.height - PAGE_H) > PAGE_UNITS_TOLERANCE
      ) {
        throw new InvalidZinePayloadException('Invalid pageUnits in zine document')
      }
      pageUnits = { width: raw.pageUnits.width, height: raw.pageUnits.height }
    }

    const nowIso = new Date().toISOString()
    const rawMeta = FanzineDocument.#isPlainRecord(raw.metadata) ? raw.metadata : {}
    const metadata: ZineDocumentV1['metadata'] = {
      title:
        typeof rawMeta.title === 'string' ? rawMeta.title.trim().slice(0, MAX_TITLE_LENGTH) : '',
      createdAt:
        typeof rawMeta.createdAt === 'string' && rawMeta.createdAt ? rawMeta.createdAt : nowIso,
      updatedAt:
        typeof rawMeta.updatedAt === 'string' && rawMeta.updatedAt ? rawMeta.updatedAt : nowIso,
      ...(typeof rawMeta.locale === 'string' && rawMeta.locale.length <= 10
        ? { locale: rawMeta.locale }
        : {}),
    }

    const rawPrint = FanzineDocument.#isPlainRecord(raw.print) ? raw.print : {}
    const print = {
      guides: typeof rawPrint.guides === 'boolean' ? rawPrint.guides : true,
      safeMargins: typeof rawPrint.safeMargins === 'boolean' ? rawPrint.safeMargins : true,
    }

    if (!Array.isArray(raw.pages)) {
      throw new InvalidZinePayloadException('Zine pages must be an array')
    }

    const referencedAssetIds = new Set<string>()
    const parsedPagesById = new Map<ZinePageId, ZineDocumentPage>()
    let totalElements = 0

    for (const rawPage of raw.pages) {
      if (
        !FanzineDocument.#isPlainRecord(rawPage) ||
        typeof rawPage.id !== 'string' ||
        !PAGE_ID_SET.has(rawPage.id)
      ) {
        throw new InvalidZinePayloadException('Invalid page id in zine document')
      }

      const pageId = rawPage.id as ZinePageId
      if (parsedPagesById.has(pageId)) {
        throw new InvalidZinePayloadException(`Duplicate page id ${pageId}`)
      }

      const style = FanzineDocument.#parsePageStyle(rawPage.style, pageId)
      if (!Array.isArray(rawPage.elements)) {
        throw new InvalidZinePayloadException(`Page ${pageId} elements must be an array`)
      }

      const elements: ZineDocumentElement[] = []
      for (const rawElement of rawPage.elements) {
        totalElements += 1
        if (totalElements > MAX_ZINE_ELEMENT_COUNT) {
          throw new InvalidZinePayloadException(
            `Document exceeds maximum of ${MAX_ZINE_ELEMENT_COUNT} elements`
          )
        }
        elements.push(FanzineDocument.#parseElement(rawElement, referencedAssetIds))
      }

      parsedPagesById.set(pageId, { id: pageId, style, elements })
    }

    const pages: ZineDocumentPage[] = PAGE_IDS.map(
      (pageId) =>
        parsedPagesById.get(pageId) ?? {
          id: pageId,
          style: { ...DEFAULT_PAGE_STYLE },
          elements: [],
        }
    )

    const filledPageCount = pages.filter(
      (page) =>
        page.elements.length > 0 ||
        page.style.backgroundColor !== DEFAULT_PAGE_STYLE.backgroundColor ||
        page.style.texture !== DEFAULT_PAGE_STYLE.texture
    ).length

    const assets = FanzineDocument.#parseAssetTable(raw.assets)

    const document: ZineDocumentV1 = {
      schemaVersion: 1,
      format: 'mini-8',
      paperSize: 'a4',
      pageUnits,
      metadata,
      print,
      pages,
      assets,
    }

    return new FanzineDocument(
      document,
      Array.from(referencedAssetIds).sort(),
      totalElements,
      filledPageCount
    )
  }

  toValue(): ZineDocumentV1 {
    return this.#value
  }

  toJson(): string {
    return JSON.stringify(this.#value)
  }

  referencedAssetIds(): readonly string[] {
    return this.#referencedAssetIds
  }

  title(): string {
    return this.#value.metadata.title
  }

  locale(): string | null {
    return this.#value.metadata.locale ?? null
  }

  elementCount(): number {
    return this.#elementCount
  }

  filledPageCount(): number {
    return this.#filledPageCount
  }

  withTitle(nextTitle: string): FanzineDocument {
    const cleaned = nextTitle.trim().slice(0, MAX_TITLE_LENGTH)
    const updated: ZineDocumentV1 = {
      ...this.#value,
      metadata: {
        ...this.#value.metadata,
        title: cleaned,
        updatedAt: new Date().toISOString(),
      },
    }

    return new FanzineDocument(
      updated,
      [...this.#referencedAssetIds],
      this.#elementCount,
      this.#filledPageCount
    )
  }

  withVerifiedAssets(
    ownedAssets: ReadonlyArray<{
      sha256: string
      mimeType: string
      bytes: number
      naturalWidth: number | null
      naturalHeight: number | null
    }>
  ): FanzineDocument {
    const ownedByHash = new Map(ownedAssets.map((asset) => [asset.sha256, asset]))
    const records: Record<string, ZineAssetRecord> = {}

    for (const sha256 of this.#referencedAssetIds) {
      const owned = ownedByHash.get(sha256)
      if (!owned || !ALLOWED_MIME_SET.has(owned.mimeType)) {
        throw new InvalidZinePayloadException('One or more referenced image assets do not exist')
      }
      const mimeType = owned.mimeType as AllowedAssetMimeType
      const existingFileName = this.#value.assets[sha256]?.fileName
      records[sha256] = {
        id: sha256,
        path: `assets/${sha256}.${MIME_TO_EXT[mimeType]}`,
        mimeType,
        bytes: owned.bytes,
        ...(owned.naturalWidth ? { naturalWidth: owned.naturalWidth } : {}),
        ...(owned.naturalHeight ? { naturalHeight: owned.naturalHeight } : {}),
        ...(existingFileName ? { fileName: existingFileName } : {}),
      }
    }

    const updated: ZineDocumentV1 = {
      ...this.#value,
      assets: records,
    }

    return new FanzineDocument(
      updated,
      [...this.#referencedAssetIds],
      this.#elementCount,
      this.#filledPageCount
    )
  }

  static #isPlainRecord(value: unknown): value is Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return false
    }
    const proto = Object.getPrototypeOf(value)
    return proto === Object.prototype || proto === null
  }

  static #isFiniteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value)
  }

  static #isPositiveNumber(value: unknown): value is number {
    return FanzineDocument.#isFiniteNumber(value) && value > 0
  }

  static #isNonNegativeNumber(value: unknown): value is number {
    return FanzineDocument.#isFiniteNumber(value) && value >= 0
  }

  static #parseHex(value: unknown): string | null {
    if (typeof value !== 'string') return null
    const trimmed = value.trim()
    if (!HEX_COLOR_PATTERN.test(trimmed)) return null
    if (trimmed.length === 4) {
      return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toLowerCase()
    }
    return trimmed.toLowerCase()
  }

  static #parsePaint(value: unknown, allowTransparent: boolean): string | null {
    if (typeof value !== 'string') return null
    if (allowTransparent && value === NO_PAINT) return NO_PAINT
    return FanzineDocument.#parseHex(value)
  }

  static #sanitizeBasename(rawName?: unknown): string | undefined {
    if (typeof rawName !== 'string' || !rawName) return undefined
    const base = rawName.split(/[\\/]/).pop()?.trim() ?? ''
    if (!base) return undefined

    let cleaned = ''
    for (let i = 0; i < base.length && cleaned.length < MAX_FILENAME_LENGTH; i++) {
      const code = base.charCodeAt(i)
      if (code >= 0x20 && code !== 0x7f) {
        cleaned += base[i]
      }
    }
    return cleaned || undefined
  }

  static #parsePageStyle(rawStyle: unknown, pageId: ZinePageId): ZinePageStyle {
    if (rawStyle === undefined) {
      return { ...DEFAULT_PAGE_STYLE }
    }
    if (!FanzineDocument.#isPlainRecord(rawStyle)) {
      throw new InvalidZinePayloadException(`Invalid page style on ${pageId}`)
    }
    const backgroundColor =
      rawStyle.backgroundColor === undefined
        ? DEFAULT_PAGE_STYLE.backgroundColor
        : FanzineDocument.#parseHex(rawStyle.backgroundColor)
    if (!backgroundColor) {
      throw new InvalidZinePayloadException(`Invalid backgroundColor on ${pageId}`)
    }

    let texture: ZinePageStyle['texture'] = DEFAULT_PAGE_STYLE.texture
    if (rawStyle.texture !== undefined) {
      if (typeof rawStyle.texture !== 'string') {
        throw new InvalidZinePayloadException(`Invalid texture on ${pageId}`)
      }
      if (PAGE_TEXTURE_SET.has(rawStyle.texture)) {
        texture = rawStyle.texture as ZinePageStyle['texture']
      }
    }

    return { backgroundColor, texture }
  }

  static #parseOptionalFilter(rawFilter: unknown): ZineImageFilter | undefined {
    if (rawFilter === undefined) return undefined
    if (typeof rawFilter !== 'string') {
      throw new InvalidZinePayloadException('Invalid image filter')
    }
    return IMAGE_FILTER_SET.has(rawFilter) ? (rawFilter as ZineImageFilter) : 'none'
  }

  static #parseOptionalRisographColor(rawColor: unknown): string | undefined {
    if (rawColor === undefined) return undefined
    if (typeof rawColor !== 'string') {
      throw new InvalidZinePayloadException('Invalid risographColor')
    }
    return FanzineDocument.#parseHex(rawColor) ?? DEFAULT_RISOGRAPH_COLOR
  }

  static #parseAssetRef(src: unknown): string {
    if (typeof src !== 'string') {
      throw new InvalidZinePayloadException('Image src must be a string')
    }
    const match = ASSET_REF_PATTERN.exec(src)
    if (!match) {
      throw new InvalidZinePayloadException('Image src must be an asset://<sha256> reference')
    }
    return match[1]
  }

  static #parseShapeImageFill(raw: unknown, referencedAssetIds: Set<string>): ZineShapeImageFill {
    if (!FanzineDocument.#isPlainRecord(raw)) {
      throw new InvalidZinePayloadException('Shape fillImage must be an object')
    }
    const assetId = FanzineDocument.#parseAssetRef(raw.src)
    referencedAssetIds.add(assetId)

    if (
      !FanzineDocument.#isPositiveNumber(raw.naturalWidth) ||
      !FanzineDocument.#isPositiveNumber(raw.naturalHeight)
    ) {
      throw new InvalidZinePayloadException('Shape fillImage dimensions must be positive numbers')
    }

    const filter = FanzineDocument.#parseOptionalFilter(raw.filter)
    const risographColor = FanzineDocument.#parseOptionalRisographColor(raw.risographColor)
    const fileName = FanzineDocument.#sanitizeBasename(raw.fileName)

    return {
      src: `asset://${assetId}`,
      naturalWidth: raw.naturalWidth,
      naturalHeight: raw.naturalHeight,
      ...(fileName ? { fileName } : {}),
      ...(filter ? { filter } : {}),
      ...(risographColor ? { risographColor } : {}),
    }
  }

  static #parseElement(raw: unknown, referencedAssetIds: Set<string>): ZineDocumentElement {
    if (!FanzineDocument.#isPlainRecord(raw)) {
      throw new InvalidZinePayloadException('Page element must be an object')
    }
    if (typeof raw.id !== 'string' || raw.id.trim().length === 0 || raw.id.length > 128) {
      throw new InvalidZinePayloadException('Element id must be a non-empty string')
    }
    if (
      !FanzineDocument.#isFiniteNumber(raw.x) ||
      !FanzineDocument.#isFiniteNumber(raw.y) ||
      !FanzineDocument.#isNonNegativeNumber(raw.width) ||
      !FanzineDocument.#isNonNegativeNumber(raw.height) ||
      !FanzineDocument.#isFiniteNumber(raw.rotation) ||
      !FanzineDocument.#isFiniteNumber(raw.opacity) ||
      Math.abs(raw.x) > MAX_ELEMENT_COORD ||
      Math.abs(raw.y) > MAX_ELEMENT_COORD ||
      raw.width > MAX_ELEMENT_SIZE ||
      raw.height > MAX_ELEMENT_SIZE
    ) {
      throw new InvalidZinePayloadException(`Invalid geometry for element ${raw.id}`)
    }

    const base = {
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
        if (typeof raw.text !== 'string' || raw.text.length > MAX_TEXT_LENGTH) {
          throw new InvalidZinePayloadException(`Invalid text content on ${raw.id}`)
        }
        if (
          typeof raw.fontFamily !== 'string' ||
          raw.fontFamily.trim().length === 0 ||
          raw.fontFamily.length > 120
        ) {
          throw new InvalidZinePayloadException(`Invalid fontFamily on ${raw.id}`)
        }
        if (
          !FanzineDocument.#isPositiveNumber(raw.fontSize) ||
          raw.fontSize > MAX_FONT_SIZE ||
          !FanzineDocument.#isPositiveNumber(raw.lineHeight) ||
          raw.lineHeight > MAX_LINE_HEIGHT
        ) {
          throw new InvalidZinePayloadException(`Invalid font metrics on ${raw.id}`)
        }
        if (raw.fontStyle !== 'normal' && raw.fontStyle !== 'bold' && raw.fontStyle !== 'italic') {
          throw new InvalidZinePayloadException(`Invalid fontStyle on ${raw.id}`)
        }
        if (raw.align !== 'left' && raw.align !== 'center' && raw.align !== 'right') {
          throw new InvalidZinePayloadException(`Invalid align on ${raw.id}`)
        }
        const fill = FanzineDocument.#parsePaint(raw.fill, false)
        if (!fill) {
          throw new InvalidZinePayloadException(`Invalid text fill color on ${raw.id}`)
        }
        return {
          ...base,
          type: 'text',
          text: raw.text,
          fontFamily: raw.fontFamily.trim(),
          fontSize: raw.fontSize,
          fontStyle: raw.fontStyle,
          fill,
          align: raw.align,
          lineHeight: raw.lineHeight,
        }
      }

      case 'image': {
        const assetId = FanzineDocument.#parseAssetRef(raw.src)
        referencedAssetIds.add(assetId)
        if (
          !FanzineDocument.#isPositiveNumber(raw.naturalWidth) ||
          !FanzineDocument.#isPositiveNumber(raw.naturalHeight)
        ) {
          throw new InvalidZinePayloadException(`Invalid image dimensions on ${raw.id}`)
        }
        const filter = FanzineDocument.#parseOptionalFilter(raw.filter)
        const risographColor = FanzineDocument.#parseOptionalRisographColor(raw.risographColor)
        const fileName = FanzineDocument.#sanitizeBasename(raw.fileName)
        return {
          ...base,
          type: 'image',
          src: `asset://${assetId}`,
          naturalWidth: raw.naturalWidth,
          naturalHeight: raw.naturalHeight,
          ...(fileName ? { fileName } : {}),
          ...(filter ? { filter } : {}),
          ...(risographColor ? { risographColor } : {}),
        }
      }

      case 'rect':
      case 'circle': {
        const fill = FanzineDocument.#parsePaint(raw.fill, true)
        const stroke = FanzineDocument.#parsePaint(raw.stroke, true)
        if (
          !fill ||
          !stroke ||
          !FanzineDocument.#isNonNegativeNumber(raw.strokeWidth) ||
          raw.strokeWidth > MAX_STROKE_WIDTH
        ) {
          throw new InvalidZinePayloadException(`Invalid shape paint on ${raw.id}`)
        }
        const fillImage =
          raw.fillImage !== undefined
            ? FanzineDocument.#parseShapeImageFill(raw.fillImage, referencedAssetIds)
            : undefined
        return {
          ...base,
          type: raw.type,
          fill,
          stroke,
          strokeWidth: raw.strokeWidth,
          ...(fillImage ? { fillImage } : {}),
        }
      }

      case 'line': {
        const stroke = FanzineDocument.#parsePaint(raw.stroke, false)
        if (
          !stroke ||
          !FanzineDocument.#isNonNegativeNumber(raw.strokeWidth) ||
          raw.strokeWidth > MAX_STROKE_WIDTH
        ) {
          throw new InvalidZinePayloadException(`Invalid line stroke on ${raw.id}`)
        }
        let dash: 'dashed' | 'dotted' | undefined
        if (raw.dash === 'dashed' || raw.dash === 'dotted') {
          dash = raw.dash
        } else if (raw.dash !== undefined && typeof raw.dash !== 'string') {
          throw new InvalidZinePayloadException(`Invalid line dash on ${raw.id}`)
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
          throw new InvalidZinePayloadException(`Invalid pattern kind on ${raw.id}`)
        }
        if (base.width > MAX_PATTERN_SIZE || base.height > MAX_PATTERN_SIZE) {
          throw new InvalidZinePayloadException(`Pattern dimensions exceed safe limit on ${raw.id}`)
        }
        const stroke = FanzineDocument.#parsePaint(raw.stroke, false)
        if (
          !stroke ||
          !FanzineDocument.#isPositiveNumber(raw.spacing) ||
          raw.spacing > MAX_PATTERN_SPACING ||
          !FanzineDocument.#isNonNegativeNumber(raw.strokeWidth) ||
          raw.strokeWidth > MAX_STROKE_WIDTH
        ) {
          throw new InvalidZinePayloadException(`Invalid pattern geometry on ${raw.id}`)
        }
        return {
          ...base,
          type: 'pattern',
          pattern: raw.pattern as 'lined' | 'dot-grid' | 'square-grid',
          spacing: raw.spacing,
          stroke,
          strokeWidth: raw.strokeWidth,
        }
      }

      default:
        throw new InvalidZinePayloadException(`Unsupported element type on ${raw.id}`)
    }
  }

  static #parseAssetTable(rawAssets: unknown): Record<string, ZineAssetRecord> {
    if (rawAssets === undefined) {
      return {}
    }
    if (!FanzineDocument.#isPlainRecord(rawAssets)) {
      throw new InvalidZinePayloadException('Zine assets must be an object')
    }

    const assets: Record<string, ZineAssetRecord> = {}
    for (const [key, rawRecord] of Object.entries(rawAssets)) {
      if (!Object.hasOwn(rawAssets, key)) continue
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
      if (!/^[0-9a-f]{64}$/.test(key) || !FanzineDocument.#isPlainRecord(rawRecord)) {
        throw new InvalidZinePayloadException(`Invalid asset table entry: ${key}`)
      }
      if (rawRecord.id !== key || typeof rawRecord.path !== 'string') {
        throw new InvalidZinePayloadException(`Mismatched asset record for ${key}`)
      }
      const pathMatch = ASSET_PATH_PATTERN.exec(rawRecord.path)
      if (!pathMatch || pathMatch[1] !== key) {
        throw new InvalidZinePayloadException(`Invalid asset path for ${key}`)
      }
      if (typeof rawRecord.mimeType !== 'string' || !ALLOWED_MIME_SET.has(rawRecord.mimeType)) {
        throw new InvalidZinePayloadException(`Unsupported asset MIME for ${key}`)
      }
      if (EXT_TO_MIME[pathMatch[2]] !== rawRecord.mimeType) {
        throw new InvalidZinePayloadException(`Asset extension/MIME mismatch for ${key}`)
      }
      if (!Number.isInteger(rawRecord.bytes) || (rawRecord.bytes as number) <= 0) {
        throw new InvalidZinePayloadException(`Invalid asset byte size for ${key}`)
      }

      const fileName = FanzineDocument.#sanitizeBasename(rawRecord.fileName)
      assets[key] = {
        id: key,
        path: rawRecord.path,
        mimeType: rawRecord.mimeType as AllowedAssetMimeType,
        bytes: rawRecord.bytes as number,
        ...(FanzineDocument.#isPositiveNumber(rawRecord.naturalWidth)
          ? { naturalWidth: rawRecord.naturalWidth }
          : {}),
        ...(FanzineDocument.#isPositiveNumber(rawRecord.naturalHeight)
          ? { naturalHeight: rawRecord.naturalHeight }
          : {}),
        ...(fileName ? { fileName } : {}),
      }
    }

    return assets
  }
}
