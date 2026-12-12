import {
  DEFAULT_PAGE_STYLE,
  DEFAULT_RISOGRAPH_COLOR,
  FONT_OPTIONS,
  IMAGE_FILTERS,
  NO_PAINT,
  PAGE_IDS,
  PAGE_TEXTURES,
  PATTERN_KINDS,
  isFillableShapeElement,
  type CircleElement,
  type FillableShapeElement,
  type FontOption,
  type ImageElement,
  type ImageFilter,
  type LineElement,
  type PageId,
  type PageStyle,
  type PageTexture,
  type PatternElement,
  type PatternKind,
  type RectElement,
  type ShapeImageFill,
  type TextElement,
  type ZineElement,
  type ZineState,
} from '../types/zine.js'
import {
  ALLOWED_ASSET_MIME_TYPES,
  FANZINE_CONTAINER_VERSION,
  FANZINE_DEFAULT_FILENAME,
  FANZINE_EXTENSION,
  FANZINE_MIME_TYPE,
  FANZINE_SCHEMA_VERSION,
  MAX_FANZINE_ARCHIVE_BYTES,
  MAX_FANZINE_ASSET_BYTES,
  MAX_FANZINE_ELEMENT_COUNT,
  MAX_FANZINE_ENTRY_COUNT,
  MAX_FANZINE_JSON_BYTES,
  MAX_FANZINE_PREVIEW_BYTES,
  MAX_FANZINE_UNCOMPRESSED_BYTES,
  ZINE_FORMATS,
  ZINE_PAPER_SIZES,
  type AllowedAssetMimeType,
  type FanzineAssetData,
  type FanzineFileErrorCode,
  type FanzineImportWarning,
  type FanzineManifestV1,
  type FanzinePreviewData,
  type HydratedZineDocument,
  type UnpackedFanzine,
  type ZineAssetRecord,
  type ZineDocumentElement,
  type ZineDocumentPage,
  type ZineDocumentV1,
  type ZineFormat,
  type ZinePaperSize,
} from '../types/fanzine_file.js'
import { parseHex } from './page_background.js'
import { sha256Hex } from './sha256.js'
import { DEFAULT_TEXT_FONT } from './zine_fonts.js'
import { PAGE_H, PAGE_W } from './zine_layout.js'
import {
  ZipArchiveError,
  createCompressedZipArchive,
  readZipArchive,
  type ZipWriteEntry,
} from './zip.js'

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder('utf-8', { fatal: true })

const ASSET_REF_PREFIX = 'asset://'
const ASSET_REF_PATTERN = /^asset:\/\/([0-9a-f]{64})$/
const ASSET_PATH_PATTERN = /^assets\/([0-9a-f]{64})\.(png|jpg|jpeg|webp|gif|avif)$/
const PREVIEW_PATH_PATTERN = /^preview\/cover\.(webp|png)$/
const MAX_TEXT_LENGTH = 50_000
const MAX_TITLE_LENGTH = 200
const MAX_FILENAME_LENGTH = 255
const MAX_ELEMENT_COORD = 100_000
const MAX_ELEMENT_SIZE = 20_000
const MAX_PATTERN_SIZE = 5_000
const MAX_PATTERN_SPACING = 5_000
const MAX_FONT_SIZE = 2_000
const MAX_LINE_HEIGHT = 20
const MAX_STROKE_WIDTH = 1_000
const PAGE_UNITS_TOLERANCE = 1

const FONT_SET = new Set<string>(FONT_OPTIONS)
const PAGE_ID_SET = new Set<string>(PAGE_IDS)
const PAGE_TEXTURE_SET = new Set<string>(PAGE_TEXTURES)
const IMAGE_FILTER_SET = new Set<string>(IMAGE_FILTERS)
const PATTERN_KIND_SET = new Set<string>(PATTERN_KINDS)
const ALLOWED_MIME_SET = new Set<string>(ALLOWED_ASSET_MIME_TYPES)
const ZINE_FORMAT_SET = new Set<string>(ZINE_FORMATS)
const ZINE_PAPER_SIZE_SET = new Set<string>(ZINE_PAPER_SIZES)

const MIME_TO_EXT: Record<AllowedAssetMimeType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
}

const EXT_TO_MIME: Record<string, AllowedAssetMimeType> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
}

export class FanzineFileError extends Error {
  readonly code: FanzineFileErrorCode

  constructor(code: FanzineFileErrorCode, message: string) {
    super(message)
    this.name = 'FanzineFileError'
    this.code = code
  }
}

export function isFanzineFile(file: Pick<File, 'name' | 'type'>): boolean {
  if (file.type === FANZINE_MIME_TYPE) {
    return true
  }

  return file.name.trim().toLowerCase().endsWith(FANZINE_EXTENSION)
}

export function buildZineFilename(
  title?: string | null,
  extension: `.${string}` = FANZINE_EXTENSION,
  fallbackFilename?: string
): string {
  const fallback = fallbackFilename ?? `fanzine${extension}`
  const normalized = (title ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/, '')

  if (!normalized) {
    return fallback.endsWith(extension) ? fallback : `${fallback}${extension}`
  }

  return `${normalized}${extension}`
}

export function buildFanzineFilename(
  title?: string | null,
  fallbackFilename: string = FANZINE_DEFAULT_FILENAME
): string {
  return buildZineFilename(title, FANZINE_EXTENSION, fallbackFilename)
}

export function sanitizeBasename(rawName?: string): string | undefined {
  if (!rawName) return undefined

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

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  let result = ''
  for (let i = start; i < start + length; i++) {
    result += String.fromCharCode(bytes[i])
  }
  return result
}

// Sniffs binary magic bytes so MIME type never trusts filenames or HTTP headers.
export function detectImageMime(bytes: Uint8Array): AllowedAssetMimeType | null {
  if (bytes.byteLength < 12) {
    return null
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png'
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }

  // WebP: RIFF....WEBP
  if (readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WEBP') {
    return 'image/webp'
  }

  // GIF: GIF87a / GIF89a
  const gifHeader = readAscii(bytes, 0, 6)
  if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') {
    return 'image/gif'
  }

  // AVIF: ISO BMFF ftyp box with avif or avis brand
  if (bytes.byteLength >= 16 && readAscii(bytes, 4, 4) === 'ftyp') {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const boxSize = Math.min(view.getUint32(0, false), bytes.byteLength)
    if (boxSize >= 16) {
      const majorBrand = readAscii(bytes, 8, 4)
      if (majorBrand === 'avif' || majorBrand === 'avis') {
        return 'image/avif'
      }
      for (let offset = 16; offset + 4 <= boxSize; offset += 4) {
        const brand = readAscii(bytes, offset, 4)
        if (brand === 'avif' || brand === 'avis') {
          return 'image/avif'
        }
      }
    }
  }

  return null
}

export function hasNonDefaultJpegOrientation(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 14 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return false
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = 2

  while (offset + 4 <= bytes.byteLength) {
    if (bytes[offset] !== 0xff) break
    while (offset < bytes.byteLength && bytes[offset] === 0xff) {
      offset += 1
    }
    if (offset >= bytes.byteLength) break
    const marker = bytes[offset]
    offset += 1

    if (marker === 0xda || marker === 0xd9) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    if (offset + 2 > bytes.byteLength) break

    const segmentLength = view.getUint16(offset, false)
    const segmentEnd = offset + segmentLength
    if (segmentLength < 2 || segmentEnd > bytes.byteLength) break

    if (
      marker === 0xe1 &&
      segmentLength >= 16 &&
      bytes[offset + 2] === 0x45 &&
      bytes[offset + 3] === 0x78 &&
      bytes[offset + 4] === 0x69 &&
      bytes[offset + 5] === 0x66 &&
      bytes[offset + 6] === 0x00 &&
      bytes[offset + 7] === 0x00
    ) {
      const tiffStart = offset + 8
      const isLittleEndian = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49
      const isBigEndian = bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d
      if ((isLittleEndian || isBigEndian) && view.getUint16(tiffStart + 2, isLittleEndian) === 42) {
        const ifdOffset = view.getUint32(tiffStart + 4, isLittleEndian)
        const ifdStart = tiffStart + ifdOffset
        if (ifdStart + 2 <= segmentEnd) {
          const entryCount = view.getUint16(ifdStart, isLittleEndian)
          for (let i = 0; i < entryCount; i++) {
            const entryOffset = ifdStart + 2 + i * 12
            if (entryOffset + 12 > segmentEnd) break
            if (view.getUint16(entryOffset, isLittleEndian) === 0x0112) {
              const orientation = view.getUint16(entryOffset + 8, isLittleEndian)
              return orientation >= 2 && orientation <= 8
            }
          }
        }
      }
    }

    offset = segmentEnd
  }

  return false
}

export function getCanonicalAssetExtension(mimeType: AllowedAssetMimeType): string {
  return MIME_TO_EXT[mimeType]
}

export function formatAssetRef(assetId: string): string {
  return `${ASSET_REF_PREFIX}${assetId}`
}

export function parseAssetRef(src: string): string | null {
  const match = ASSET_REF_PATTERN.exec(src)
  return match ? match[1] : null
}

export type AssetSourceResolver = (src: string) => Promise<Uint8Array<ArrayBuffer>>

export type SerializeZineDocumentOptions = {
  title?: string
  createdAt?: string | null
  updatedAt?: string
  locale?: string
  preview?: FanzinePreviewData | null
}

export type SerializedFanzinePackage = {
  manifest: FanzineManifestV1
  document: ZineDocumentV1
  assets: Map<string, FanzineAssetData>
  preview: FanzinePreviewData | null
}

function omitPageId<T extends ZineElement>(element: T): Omit<T, 'pageId'> {
  const copy = { ...element } as Omit<T, 'pageId'> & { pageId?: PageId }
  delete copy.pageId
  return copy
}

export async function serializeZineStateToDocument(
  state: ZineState,
  resolveAssetBytes: AssetSourceResolver,
  options: SerializeZineDocumentOptions = {}
): Promise<SerializedFanzinePackage> {
  const nowIso = options.updatedAt ?? new Date().toISOString()
  const title = (options.title ?? state.documentMeta?.title ?? '').trim().slice(0, MAX_TITLE_LENGTH)
  const createdAt = options.createdAt ?? state.documentMeta?.createdAt ?? nowIso

  const srcToAssetId = new Map<string, string>()
  const assetRecords: Record<string, ZineAssetRecord> = {}
  const assetBinaries = new Map<string, FanzineAssetData>()

  async function registerImageAsset(
    src: string,
    meta: { naturalWidth?: number; naturalHeight?: number; fileName?: string }
  ): Promise<string> {
    const existingId = srcToAssetId.get(src)
    if (existingId) {
      return formatAssetRef(existingId)
    }

    const rawBytes = await resolveAssetBytes(src)
    if (rawBytes.byteLength === 0 || rawBytes.byteLength > MAX_FANZINE_ASSET_BYTES) {
      throw new FanzineFileError('INVALID_ASSET', 'Image asset exceeds allowed size or is empty')
    }

    const mimeType = detectImageMime(rawBytes)
    if (!mimeType) {
      throw new FanzineFileError('INVALID_ASSET', 'Unsupported or invalid image asset format')
    }

    const assetId = await sha256Hex(rawBytes)
    srcToAssetId.set(src, assetId)

    if (!assetBinaries.has(assetId)) {
      const ext = getCanonicalAssetExtension(mimeType)
      const path = `assets/${assetId}.${ext}`
      assetBinaries.set(assetId, {
        id: assetId,
        path,
        mimeType,
        bytes: rawBytes,
      })

      const record: ZineAssetRecord = {
        id: assetId,
        path,
        mimeType,
        bytes: rawBytes.byteLength,
      }
      if (meta.naturalWidth && meta.naturalWidth > 0) record.naturalWidth = meta.naturalWidth
      if (meta.naturalHeight && meta.naturalHeight > 0) record.naturalHeight = meta.naturalHeight
      const safeFileName = sanitizeBasename(meta.fileName)
      if (safeFileName) record.fileName = safeFileName

      assetRecords[assetId] = record
    }

    return formatAssetRef(assetId)
  }

  const pages: ZineDocumentPage[] = []
  let elementCount = 0

  for (const pageId of PAGE_IDS) {
    const rawStyle = state.pageStyles[pageId] ?? DEFAULT_PAGE_STYLE
    const style: PageStyle = {
      backgroundColor: parseHex(rawStyle.backgroundColor) ?? DEFAULT_PAGE_STYLE.backgroundColor,
      texture: PAGE_TEXTURE_SET.has(rawStyle.texture)
        ? rawStyle.texture
        : DEFAULT_PAGE_STYLE.texture,
    }

    const elements: ZineDocumentElement[] = []
    const ids = state.pageElementIds[pageId] ?? []

    for (const id of ids) {
      const element = state.elements[id]
      if (!element) continue

      elementCount += 1

      if (element.type === 'image') {
        const assetRef = await registerImageAsset(element.src, {
          naturalWidth: element.naturalWidth,
          naturalHeight: element.naturalHeight,
          fileName: element.fileName,
        })
        const rest = omitPageId(element)
        const safeFileName = sanitizeBasename(element.fileName)
        const serialized: Omit<ImageElement, 'pageId'> = {
          ...rest,
          src: assetRef,
          ...(safeFileName ? { fileName: safeFileName } : { fileName: undefined }),
        }
        if (serialized.fileName === undefined) delete serialized.fileName
        if (serialized.filter === undefined) delete serialized.filter
        if (serialized.risographColor === undefined) delete serialized.risographColor
        elements.push(serialized)
        continue
      }

      if (isFillableShapeElement(element)) {
        const rest = omitPageId(element)
        if (element.fillImage) {
          const assetRef = await registerImageAsset(element.fillImage.src, {
            naturalWidth: element.fillImage.naturalWidth,
            naturalHeight: element.fillImage.naturalHeight,
            fileName: element.fillImage.fileName,
          })
          const safeFileName = sanitizeBasename(element.fillImage.fileName)
          const nextFillImage: ShapeImageFill = {
            src: assetRef,
            naturalWidth: element.fillImage.naturalWidth,
            naturalHeight: element.fillImage.naturalHeight,
            ...(safeFileName ? { fileName: safeFileName } : {}),
            ...(element.fillImage.filter ? { filter: element.fillImage.filter } : {}),
            ...(element.fillImage.risographColor
              ? { risographColor: element.fillImage.risographColor }
              : {}),
          }
          elements.push({ ...rest, fillImage: nextFillImage } as ZineDocumentElement)
        } else {
          const cleaned = { ...rest }
          delete cleaned.fillImage
          elements.push(cleaned as ZineDocumentElement)
        }
        continue
      }

      elements.push(omitPageId(element) as ZineDocumentElement)
    }

    pages.push({ id: pageId, style, elements })
  }

  const document: ZineDocumentV1 = {
    schemaVersion: FANZINE_SCHEMA_VERSION,
    format: 'mini-8',
    paperSize: 'a4',
    pageUnits: {
      width: PAGE_W,
      height: PAGE_H,
    },
    metadata: {
      title,
      createdAt,
      updatedAt: nowIso,
      ...(options.locale ? { locale: options.locale } : {}),
    },
    print: {
      guides: Boolean(state.exportGuides),
      safeMargins: state.exportSafeMargins !== false,
    },
    pages,
    assets: assetRecords,
  }

  const preview = options.preview ?? null
  const manifest: FanzineManifestV1 = {
    containerVersion: FANZINE_CONTAINER_VERSION,
    schemaVersion: FANZINE_SCHEMA_VERSION,
    type: FANZINE_MIME_TYPE,
    app: { name: 'fanzines.app' },
    entry: 'zine.json',
    preview: preview ? preview.path : null,
    title,
    format: document.format,
    paperSize: document.paperSize,
    pageCount: pages.length,
    elementCount,
    assetCount: assetBinaries.size,
    createdAt,
    updatedAt: nowIso,
  }

  return {
    manifest,
    document,
    assets: assetBinaries,
    preview,
  }
}

export async function packFanzineArchive(
  pkg: SerializedFanzinePackage,
  modifiedAt: Date = new Date()
): Promise<Uint8Array<ArrayBuffer>> {
  const entries: ZipWriteEntry[] = [
    {
      name: 'manifest.json',
      data: textEncoder.encode(`${JSON.stringify(pkg.manifest, null, 2)}\n`),
      compress: true,
    },
    {
      name: 'zine.json',
      data: textEncoder.encode(`${JSON.stringify(pkg.document, null, 2)}\n`),
      compress: true,
    },
  ]

  const sortedAssets = Array.from(pkg.assets.values()).sort((a, b) => a.path.localeCompare(b.path))
  for (const asset of sortedAssets) {
    entries.push({
      name: asset.path,
      data: asset.bytes,
      compress: false,
    })
  }

  if (pkg.preview) {
    entries.push({
      name: pkg.preview.path,
      data: pkg.preview.bytes,
      compress: false,
    })
  }

  return createCompressedZipArchive(entries, modifiedAt)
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

function parseJsonBytes(
  bytes: Uint8Array,
  errorCode: FanzineFileErrorCode,
  label: string
): unknown {
  try {
    return JSON.parse(textDecoder.decode(bytes))
  } catch {
    throw new FanzineFileError(errorCode, `${label} is not valid UTF-8 JSON`)
  }
}

function parseManifest(raw: unknown): FanzineManifestV1 {
  if (!isPlainRecord(raw)) {
    throw new FanzineFileError('INVALID_MANIFEST', 'manifest.json must be a JSON object')
  }

  const containerVersion = raw.containerVersion
  if (!Number.isInteger(containerVersion) || (containerVersion as number) < 1) {
    throw new FanzineFileError('INVALID_MANIFEST', 'Invalid containerVersion in manifest.json')
  }
  if ((containerVersion as number) > FANZINE_CONTAINER_VERSION) {
    throw new FanzineFileError(
      'UNSUPPORTED_VERSION',
      `Unsupported containerVersion ${containerVersion}`
    )
  }

  const schemaVersion = raw.schemaVersion
  if (!Number.isInteger(schemaVersion) || (schemaVersion as number) < 1) {
    throw new FanzineFileError('INVALID_MANIFEST', 'Invalid schemaVersion in manifest.json')
  }
  if ((schemaVersion as number) > FANZINE_SCHEMA_VERSION) {
    throw new FanzineFileError('UNSUPPORTED_VERSION', `Unsupported schemaVersion ${schemaVersion}`)
  }

  if (raw.entry !== undefined && raw.entry !== 'zine.json') {
    throw new FanzineFileError('INVALID_MANIFEST', 'Unsupported manifest entry target')
  }

  const format = raw.format ?? 'mini-8'
  if (typeof format !== 'string' || !ZINE_FORMAT_SET.has(format)) {
    throw new FanzineFileError('UNSUPPORTED_FORMAT', `Unsupported zine format: ${String(format)}`)
  }

  const paperSize = raw.paperSize ?? 'a4'
  if (typeof paperSize !== 'string' || !ZINE_PAPER_SIZE_SET.has(paperSize)) {
    throw new FanzineFileError('UNSUPPORTED_FORMAT', `Unsupported paper size: ${String(paperSize)}`)
  }

  const preview =
    raw.preview === 'preview/cover.webp' || raw.preview === 'preview/cover.png' ? raw.preview : null
  const nowIso = new Date().toISOString()

  return {
    containerVersion: 1,
    schemaVersion: 1,
    type: FANZINE_MIME_TYPE,
    app: { name: 'fanzines.app' },
    entry: 'zine.json',
    preview,
    title: typeof raw.title === 'string' ? raw.title.trim().slice(0, MAX_TITLE_LENGTH) : '',
    format: format as ZineFormat,
    paperSize: paperSize as ZinePaperSize,
    pageCount:
      Number.isInteger(raw.pageCount) && (raw.pageCount as number) >= 0
        ? (raw.pageCount as number)
        : PAGE_IDS.length,
    elementCount:
      Number.isInteger(raw.elementCount) && (raw.elementCount as number) >= 0
        ? (raw.elementCount as number)
        : 0,
    assetCount:
      Number.isInteger(raw.assetCount) && (raw.assetCount as number) >= 0
        ? (raw.assetCount as number)
        : 0,
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : nowIso,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : nowIso,
  }
}

function addUniqueWarning(
  warnings: FanzineImportWarning[],
  seen: Set<string>,
  warning: FanzineImportWarning
) {
  const key = `${warning.code}:${warning.value}`
  if (seen.has(key)) return
  seen.add(key)
  warnings.push(warning)
}

function parsePaint(value: unknown, allowTransparent: boolean): string | null {
  if (typeof value !== 'string') return null
  if (allowTransparent && value === NO_PAINT) return NO_PAINT
  return parseHex(value)
}

function parseOptionalFilter(
  rawFilter: unknown,
  warnings: FanzineImportWarning[],
  seenWarnings: Set<string>
): ImageFilter | undefined {
  if (rawFilter === undefined) return undefined
  if (typeof rawFilter !== 'string') {
    throw new FanzineFileError('INVALID_DOCUMENT', 'Invalid image filter value')
  }
  if (IMAGE_FILTER_SET.has(rawFilter)) {
    return rawFilter as ImageFilter
  }

  addUniqueWarning(warnings, seenWarnings, { code: 'UNKNOWN_FILTER', value: rawFilter })
  return 'none'
}

function parseOptionalRisographColor(rawColor: unknown): string | undefined {
  if (rawColor === undefined) return undefined
  if (typeof rawColor !== 'string') {
    throw new FanzineFileError('INVALID_DOCUMENT', 'Invalid risographColor value')
  }
  return parseHex(rawColor) ?? DEFAULT_RISOGRAPH_COLOR
}

function parseShapeImageFill(
  raw: unknown,
  referencedAssetIds: Set<string>,
  warnings: FanzineImportWarning[],
  seenWarnings: Set<string>
): ShapeImageFill {
  if (!isPlainRecord(raw)) {
    throw new FanzineFileError('INVALID_DOCUMENT', 'Shape fillImage must be an object')
  }

  if (typeof raw.src !== 'string') {
    throw new FanzineFileError('INVALID_DOCUMENT', 'Shape fillImage.src must be a string')
  }

  const assetId = parseAssetRef(raw.src)
  if (!assetId) {
    throw new FanzineFileError('INVALID_DOCUMENT', 'Shape fillImage.src must be an asset:// ref')
  }
  referencedAssetIds.add(assetId)

  if (!isPositiveNumber(raw.naturalWidth) || !isPositiveNumber(raw.naturalHeight)) {
    throw new FanzineFileError(
      'INVALID_DOCUMENT',
      'Shape fillImage dimensions must be positive numbers'
    )
  }

  const filter = parseOptionalFilter(raw.filter, warnings, seenWarnings)
  const risographColor = parseOptionalRisographColor(raw.risographColor)
  const fileName = typeof raw.fileName === 'string' ? sanitizeBasename(raw.fileName) : undefined

  return {
    src: formatAssetRef(assetId),
    naturalWidth: raw.naturalWidth,
    naturalHeight: raw.naturalHeight,
    ...(fileName ? { fileName } : {}),
    ...(filter ? { filter } : {}),
    ...(risographColor ? { risographColor } : {}),
  }
}

function parseElement(
  raw: unknown,
  referencedAssetIds: Set<string>,
  warnings: FanzineImportWarning[],
  seenWarnings: Set<string>
): ZineDocumentElement {
  if (!isPlainRecord(raw)) {
    throw new FanzineFileError('INVALID_DOCUMENT', 'Page element must be an object')
  }

  if (typeof raw.id !== 'string' || raw.id.trim().length === 0 || raw.id.length > 128) {
    throw new FanzineFileError('INVALID_DOCUMENT', 'Element id must be a non-empty string')
  }

  if (
    !isFiniteNumber(raw.x) ||
    !isFiniteNumber(raw.y) ||
    !isNonNegativeNumber(raw.width) ||
    !isNonNegativeNumber(raw.height) ||
    !isFiniteNumber(raw.rotation) ||
    !isFiniteNumber(raw.opacity) ||
    Math.abs(raw.x) > MAX_ELEMENT_COORD ||
    Math.abs(raw.y) > MAX_ELEMENT_COORD ||
    raw.width > MAX_ELEMENT_SIZE ||
    raw.height > MAX_ELEMENT_SIZE
  ) {
    throw new FanzineFileError('INVALID_DOCUMENT', `Invalid geometry for element ${raw.id}`)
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
        throw new FanzineFileError('INVALID_DOCUMENT', `Invalid text content on ${raw.id}`)
      }
      if (typeof raw.fontFamily !== 'string' || raw.fontFamily.trim().length === 0) {
        throw new FanzineFileError('INVALID_DOCUMENT', `Invalid fontFamily on ${raw.id}`)
      }
      let fontFamily: FontOption = DEFAULT_TEXT_FONT
      if (FONT_SET.has(raw.fontFamily)) {
        fontFamily = raw.fontFamily as FontOption
      } else {
        addUniqueWarning(warnings, seenWarnings, { code: 'UNKNOWN_FONT', value: raw.fontFamily })
      }

      if (
        !isPositiveNumber(raw.fontSize) ||
        raw.fontSize > MAX_FONT_SIZE ||
        !isPositiveNumber(raw.lineHeight) ||
        raw.lineHeight > MAX_LINE_HEIGHT
      ) {
        throw new FanzineFileError('INVALID_DOCUMENT', `Invalid font metrics on ${raw.id}`)
      }

      if (raw.fontStyle !== 'normal' && raw.fontStyle !== 'bold' && raw.fontStyle !== 'italic') {
        throw new FanzineFileError('INVALID_DOCUMENT', `Invalid fontStyle on ${raw.id}`)
      }

      if (raw.align !== 'left' && raw.align !== 'center' && raw.align !== 'right') {
        throw new FanzineFileError('INVALID_DOCUMENT', `Invalid align on ${raw.id}`)
      }

      const fill = parsePaint(raw.fill, false)
      if (!fill) {
        throw new FanzineFileError('INVALID_DOCUMENT', `Invalid text fill color on ${raw.id}`)
      }

      const element: Omit<TextElement, 'pageId'> = {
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
      return element
    }

    case 'image': {
      if (typeof raw.src !== 'string') {
        throw new FanzineFileError('INVALID_DOCUMENT', `Missing image src on ${raw.id}`)
      }
      const assetId = parseAssetRef(raw.src)
      if (!assetId) {
        throw new FanzineFileError(
          'INVALID_DOCUMENT',
          `Image src must be an asset:// ref on ${raw.id}`
        )
      }
      referencedAssetIds.add(assetId)

      if (!isPositiveNumber(raw.naturalWidth) || !isPositiveNumber(raw.naturalHeight)) {
        throw new FanzineFileError('INVALID_DOCUMENT', `Invalid image dimensions on ${raw.id}`)
      }

      const filter = parseOptionalFilter(raw.filter, warnings, seenWarnings)
      const risographColor = parseOptionalRisographColor(raw.risographColor)
      const fileName = typeof raw.fileName === 'string' ? sanitizeBasename(raw.fileName) : undefined

      const element: Omit<ImageElement, 'pageId'> = {
        ...base,
        type: 'image',
        src: formatAssetRef(assetId),
        naturalWidth: raw.naturalWidth,
        naturalHeight: raw.naturalHeight,
        ...(fileName ? { fileName } : {}),
        ...(filter ? { filter } : {}),
        ...(risographColor ? { risographColor } : {}),
      }
      return element
    }

    case 'rect':
    case 'circle': {
      const fill = parsePaint(raw.fill, true)
      const stroke = parsePaint(raw.stroke, true)
      if (
        !fill ||
        !stroke ||
        !isNonNegativeNumber(raw.strokeWidth) ||
        raw.strokeWidth > MAX_STROKE_WIDTH
      ) {
        throw new FanzineFileError('INVALID_DOCUMENT', `Invalid shape paint on ${raw.id}`)
      }

      const fillImage =
        raw.fillImage !== undefined
          ? parseShapeImageFill(raw.fillImage, referencedAssetIds, warnings, seenWarnings)
          : undefined

      const element: Omit<RectElement | CircleElement, 'pageId'> = {
        ...base,
        type: raw.type,
        fill,
        stroke,
        strokeWidth: raw.strokeWidth,
        ...(fillImage ? { fillImage } : {}),
      }
      return element
    }

    case 'line': {
      const stroke = parsePaint(raw.stroke, false)
      if (!stroke || !isNonNegativeNumber(raw.strokeWidth) || raw.strokeWidth > MAX_STROKE_WIDTH) {
        throw new FanzineFileError('INVALID_DOCUMENT', `Invalid line stroke on ${raw.id}`)
      }

      let dash: LineElement['dash']
      if (raw.dash !== undefined) {
        if (raw.dash === 'dashed' || raw.dash === 'dotted') {
          dash = raw.dash
        } else if (typeof raw.dash === 'string') {
          addUniqueWarning(warnings, seenWarnings, { code: 'UNKNOWN_LINE_DASH', value: raw.dash })
        } else {
          throw new FanzineFileError('INVALID_DOCUMENT', `Invalid line dash on ${raw.id}`)
        }
      }

      const element: Omit<LineElement, 'pageId'> = {
        ...base,
        type: 'line',
        stroke,
        strokeWidth: raw.strokeWidth,
        ...(dash ? { dash } : {}),
      }
      return element
    }

    case 'pattern': {
      if (typeof raw.pattern !== 'string' || !PATTERN_KIND_SET.has(raw.pattern)) {
        throw new FanzineFileError('INVALID_DOCUMENT', `Invalid pattern kind on ${raw.id}`)
      }
      if (base.width > MAX_PATTERN_SIZE || base.height > MAX_PATTERN_SIZE) {
        throw new FanzineFileError(
          'INVALID_DOCUMENT',
          `Pattern dimensions exceed safe limit on ${raw.id}`
        )
      }
      const stroke = parsePaint(raw.stroke, false)
      if (
        !stroke ||
        !isPositiveNumber(raw.spacing) ||
        raw.spacing > MAX_PATTERN_SPACING ||
        !isNonNegativeNumber(raw.strokeWidth) ||
        raw.strokeWidth > MAX_STROKE_WIDTH
      ) {
        throw new FanzineFileError('INVALID_DOCUMENT', `Invalid pattern geometry on ${raw.id}`)
      }

      const element: Omit<PatternElement, 'pageId'> = {
        ...base,
        type: 'pattern',
        pattern: raw.pattern as PatternKind,
        spacing: raw.spacing,
        stroke,
        strokeWidth: raw.strokeWidth,
      }
      return element
    }

    default:
      throw new FanzineFileError('INVALID_DOCUMENT', `Unsupported element type on ${raw.id}`)
  }
}

function parseZineDocumentV1(
  raw: Record<string, unknown>,
  warnings: FanzineImportWarning[],
  seenWarnings: Set<string>
): { document: ZineDocumentV1; referencedAssetIds: Set<string> } {
  const format = raw.format
  if (typeof format !== 'string' || !ZINE_FORMAT_SET.has(format)) {
    throw new FanzineFileError('UNSUPPORTED_FORMAT', `Unsupported zine format: ${String(format)}`)
  }

  const paperSize = raw.paperSize
  if (typeof paperSize !== 'string' || !ZINE_PAPER_SIZE_SET.has(paperSize)) {
    throw new FanzineFileError('UNSUPPORTED_FORMAT', `Unsupported paper size: ${String(paperSize)}`)
  }

  let pageUnits = { width: PAGE_W, height: PAGE_H }
  if (raw.pageUnits !== undefined) {
    if (
      !isPlainRecord(raw.pageUnits) ||
      !isPositiveNumber(raw.pageUnits.width) ||
      !isPositiveNumber(raw.pageUnits.height)
    ) {
      throw new FanzineFileError('INVALID_DOCUMENT', 'Invalid pageUnits in zine.json')
    }
    if (
      Math.abs(raw.pageUnits.width - PAGE_W) > PAGE_UNITS_TOLERANCE ||
      Math.abs(raw.pageUnits.height - PAGE_H) > PAGE_UNITS_TOLERANCE
    ) {
      throw new FanzineFileError('UNSUPPORTED_FORMAT', 'Unsupported pageUnits dimensions')
    }
    pageUnits = { width: raw.pageUnits.width, height: raw.pageUnits.height }
  }

  const nowIso = new Date().toISOString()
  const rawMeta = isPlainRecord(raw.metadata) ? raw.metadata : {}
  const metadata = {
    title: typeof rawMeta.title === 'string' ? rawMeta.title.trim().slice(0, MAX_TITLE_LENGTH) : '',
    createdAt:
      typeof rawMeta.createdAt === 'string' && rawMeta.createdAt ? rawMeta.createdAt : nowIso,
    updatedAt:
      typeof rawMeta.updatedAt === 'string' && rawMeta.updatedAt ? rawMeta.updatedAt : nowIso,
    ...(typeof rawMeta.locale === 'string' && rawMeta.locale ? { locale: rawMeta.locale } : {}),
  }

  const rawPrint = isPlainRecord(raw.print) ? raw.print : {}
  const print = {
    guides: typeof rawPrint.guides === 'boolean' ? rawPrint.guides : true,
    safeMargins: typeof rawPrint.safeMargins === 'boolean' ? rawPrint.safeMargins : true,
  }

  if (!Array.isArray(raw.pages)) {
    throw new FanzineFileError('INVALID_DOCUMENT', 'zine.json pages must be an array')
  }

  const referencedAssetIds = new Set<string>()
  const parsedPagesById = new Map<PageId, ZineDocumentPage>()
  let totalElements = 0

  for (const rawPage of raw.pages) {
    if (!isPlainRecord(rawPage) || typeof rawPage.id !== 'string' || !PAGE_ID_SET.has(rawPage.id)) {
      throw new FanzineFileError('INVALID_DOCUMENT', 'Invalid page id in zine.json')
    }

    const pageId = rawPage.id as PageId
    if (parsedPagesById.has(pageId)) {
      throw new FanzineFileError('INVALID_DOCUMENT', `Duplicate page id ${pageId} in zine.json`)
    }

    let style: PageStyle = { ...DEFAULT_PAGE_STYLE }
    if (rawPage.style !== undefined) {
      if (!isPlainRecord(rawPage.style)) {
        throw new FanzineFileError('INVALID_DOCUMENT', `Invalid page style on ${pageId}`)
      }
      const bg =
        rawPage.style.backgroundColor === undefined
          ? DEFAULT_PAGE_STYLE.backgroundColor
          : parsePaint(rawPage.style.backgroundColor, false)
      if (!bg) {
        throw new FanzineFileError('INVALID_DOCUMENT', `Invalid backgroundColor on ${pageId}`)
      }

      let texture: PageTexture = DEFAULT_PAGE_STYLE.texture
      if (rawPage.style.texture !== undefined) {
        if (typeof rawPage.style.texture !== 'string') {
          throw new FanzineFileError('INVALID_DOCUMENT', `Invalid texture on ${pageId}`)
        }
        if (PAGE_TEXTURE_SET.has(rawPage.style.texture)) {
          texture = rawPage.style.texture as PageTexture
        } else {
          addUniqueWarning(warnings, seenWarnings, {
            code: 'UNKNOWN_TEXTURE',
            value: rawPage.style.texture,
          })
        }
      }

      style = { backgroundColor: bg, texture }
    }

    if (!Array.isArray(rawPage.elements)) {
      throw new FanzineFileError('INVALID_DOCUMENT', `Page ${pageId} elements must be an array`)
    }

    const elements: ZineDocumentElement[] = []
    for (const rawElement of rawPage.elements) {
      totalElements += 1
      if (totalElements > MAX_FANZINE_ELEMENT_COUNT) {
        throw new FanzineFileError(
          'INVALID_DOCUMENT',
          `Document exceeds maximum of ${MAX_FANZINE_ELEMENT_COUNT} elements`
        )
      }
      elements.push(parseElement(rawElement, referencedAssetIds, warnings, seenWarnings))
    }

    parsedPagesById.set(pageId, { id: pageId, style, elements })
  }

  // Canonicalize pages in reading order, defaulting any omitted page to an empty default page.
  const pages: ZineDocumentPage[] = PAGE_IDS.map(
    (pageId) =>
      parsedPagesById.get(pageId) ?? {
        id: pageId,
        style: { ...DEFAULT_PAGE_STYLE },
        elements: [],
      }
  )

  const assets: Record<string, ZineAssetRecord> = {}
  if (raw.assets !== undefined) {
    if (!isPlainRecord(raw.assets)) {
      throw new FanzineFileError('INVALID_DOCUMENT', 'zine.json assets must be an object')
    }

    for (const [key, rawRecord] of Object.entries(raw.assets)) {
      if (!Object.hasOwn(raw.assets, key)) continue
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
      if (!/^[0-9a-f]{64}$/.test(key) || !isPlainRecord(rawRecord)) {
        throw new FanzineFileError('INVALID_DOCUMENT', `Invalid asset table entry: ${key}`)
      }
      if (rawRecord.id !== key || typeof rawRecord.path !== 'string') {
        throw new FanzineFileError('INVALID_DOCUMENT', `Mismatched asset record for ${key}`)
      }
      const pathMatch = ASSET_PATH_PATTERN.exec(rawRecord.path)
      if (!pathMatch || pathMatch[1] !== key) {
        throw new FanzineFileError('INVALID_ASSET', `Invalid asset path for ${key}`)
      }
      if (typeof rawRecord.mimeType !== 'string' || !ALLOWED_MIME_SET.has(rawRecord.mimeType)) {
        throw new FanzineFileError('INVALID_ASSET', `Unsupported asset MIME for ${key}`)
      }
      if (EXT_TO_MIME[pathMatch[2]] !== rawRecord.mimeType) {
        throw new FanzineFileError('INVALID_ASSET', `Asset extension/MIME mismatch for ${key}`)
      }
      if (!Number.isInteger(rawRecord.bytes) || (rawRecord.bytes as number) <= 0) {
        throw new FanzineFileError('INVALID_ASSET', `Invalid asset byte size for ${key}`)
      }

      const record: ZineAssetRecord = {
        id: key,
        path: rawRecord.path,
        mimeType: rawRecord.mimeType as AllowedAssetMimeType,
        bytes: rawRecord.bytes as number,
        ...(isPositiveNumber(rawRecord.naturalWidth)
          ? { naturalWidth: rawRecord.naturalWidth }
          : {}),
        ...(isPositiveNumber(rawRecord.naturalHeight)
          ? { naturalHeight: rawRecord.naturalHeight }
          : {}),
        ...(typeof rawRecord.fileName === 'string' && sanitizeBasename(rawRecord.fileName)
          ? { fileName: sanitizeBasename(rawRecord.fileName) }
          : {}),
      }

      assets[key] = record
    }
  }

  return {
    document: {
      schemaVersion: 1,
      format: format as ZineFormat,
      paperSize: paperSize as ZinePaperSize,
      pageUnits,
      metadata,
      print,
      pages,
      assets,
    },
    referencedAssetIds,
  }
}

// Version-dispatch seam for future schema migrations (e.g., v1 -> v2).
export function migrateZineDocument(
  raw: unknown,
  warnings: FanzineImportWarning[] = [],
  seenWarnings: Set<string> = new Set()
): { document: ZineDocumentV1; referencedAssetIds: Set<string> } {
  if (!isPlainRecord(raw)) {
    throw new FanzineFileError('INVALID_DOCUMENT', 'zine.json must be a JSON object')
  }

  const version = raw.schemaVersion
  if (!Number.isInteger(version) || (version as number) < 1) {
    throw new FanzineFileError('INVALID_DOCUMENT', 'Invalid schemaVersion in zine.json')
  }
  if ((version as number) > FANZINE_SCHEMA_VERSION) {
    throw new FanzineFileError('UNSUPPORTED_VERSION', `Unsupported schemaVersion ${version}`)
  }

  return parseZineDocumentV1(raw, warnings, seenWarnings)
}

function mapZipError(error: unknown): FanzineFileError {
  if (error instanceof FanzineFileError) {
    return error
  }

  if (error instanceof ZipArchiveError) {
    switch (error.code) {
      case 'ARCHIVE_TOO_LARGE':
        return new FanzineFileError('FILE_TOO_LARGE', error.message)
      case 'UNSAFE_PATH':
        return new FanzineFileError('UNSAFE_PATH', error.message)
      case 'ENTRY_LIMIT_EXCEEDED':
      case 'UNCOMPRESSED_LIMIT_EXCEEDED':
      case 'COMPRESSION_RATIO_EXCEEDED':
        return new FanzineFileError('ARCHIVE_LIMIT_EXCEEDED', error.message)
      default:
        return new FanzineFileError('INVALID_ARCHIVE', error.message)
    }
  }

  return new FanzineFileError('INVALID_ARCHIVE', 'Failed to read .fanzine archive')
}

function isKnownFanzineEntryPath(path: string): boolean {
  return (
    path === 'manifest.json' ||
    path === 'zine.json' ||
    ASSET_PATH_PATTERN.test(path) ||
    PREVIEW_PATH_PATTERN.test(path)
  )
}

function maxUncompressedBytesForPath(path: string): number {
  if (path === 'manifest.json' || path === 'zine.json') {
    return MAX_FANZINE_JSON_BYTES
  }
  if (PREVIEW_PATH_PATTERN.test(path)) {
    return MAX_FANZINE_PREVIEW_BYTES
  }
  return MAX_FANZINE_ASSET_BYTES
}

export async function unpackFanzineArchive(bytes: Uint8Array): Promise<UnpackedFanzine> {
  if (bytes.byteLength > MAX_FANZINE_ARCHIVE_BYTES) {
    throw new FanzineFileError('FILE_TOO_LARGE', 'Fanzine archive exceeds maximum allowed size')
  }

  let entries
  try {
    entries = await readZipArchive(bytes, {
      maxArchiveBytes: MAX_FANZINE_ARCHIVE_BYTES,
      maxTotalUncompressedBytes: MAX_FANZINE_UNCOMPRESSED_BYTES,
      maxEntryCount: MAX_FANZINE_ENTRY_COUNT,
      maxEntryUncompressedBytes: MAX_FANZINE_ASSET_BYTES,
      maxEntryUncompressedBytesForPath: maxUncompressedBytesForPath,
      shouldReadEntry: isKnownFanzineEntryPath,
    })
  } catch (error) {
    throw mapZipError(error)
  }

  const byPath = new Map(entries.map((entry) => [entry.name, entry]))

  const manifestEntry = byPath.get('manifest.json')
  if (!manifestEntry) {
    throw new FanzineFileError('MISSING_MANIFEST', 'Archive is missing manifest.json')
  }

  const manifest = parseManifest(
    parseJsonBytes(manifestEntry.data, 'INVALID_MANIFEST', 'manifest.json')
  )

  const documentEntry = byPath.get('zine.json')
  if (!documentEntry) {
    throw new FanzineFileError('MISSING_DOCUMENT', 'Archive is missing zine.json')
  }

  const warnings: FanzineImportWarning[] = []
  const seenWarnings = new Set<string>()
  const { document, referencedAssetIds } = migrateZineDocument(
    parseJsonBytes(documentEntry.data, 'INVALID_DOCUMENT', 'zine.json'),
    warnings,
    seenWarnings
  )

  if (document.format !== manifest.format || document.paperSize !== manifest.paperSize) {
    throw new FanzineFileError(
      'INVALID_MANIFEST',
      'manifest.json format/paperSize does not match zine.json'
    )
  }

  // Verify every asset referenced by the document exists, matches magic bytes, and matches SHA-256.
  const verifiedAssets = new Map<string, FanzineAssetData>()

  for (const assetId of referencedAssetIds) {
    const record = Object.hasOwn(document.assets, assetId) ? document.assets[assetId] : undefined
    if (!record) {
      throw new FanzineFileError('MISSING_ASSET', `Asset metadata missing for ${assetId}`)
    }

    const entry = byPath.get(record.path)
    if (!entry) {
      throw new FanzineFileError('MISSING_ASSET', `Asset file missing in archive: ${record.path}`)
    }

    if (entry.data.byteLength !== record.bytes) {
      throw new FanzineFileError('INVALID_ASSET', `Asset byte size mismatch for ${record.path}`)
    }

    const sniffedMime = detectImageMime(entry.data)
    if (!sniffedMime || sniffedMime !== record.mimeType) {
      throw new FanzineFileError(
        'INVALID_ASSET',
        `Asset binary content does not match declared MIME for ${record.path}`
      )
    }

    const actualHash = await sha256Hex(entry.data)
    if (actualHash !== assetId) {
      throw new FanzineFileError('INVALID_ASSET', `Asset SHA-256 integrity mismatch for ${assetId}`)
    }

    verifiedAssets.set(assetId, {
      id: assetId,
      path: record.path,
      mimeType: sniffedMime,
      bytes: entry.data,
    })
  }

  let preview: FanzinePreviewData | null = null
  if (manifest.preview) {
    const previewEntry = byPath.get(manifest.preview)
    if (previewEntry) {
      const previewMime = detectImageMime(previewEntry.data)
      if (previewMime === 'image/webp' || previewMime === 'image/png') {
        preview = {
          path: manifest.preview,
          mimeType: previewMime,
          bytes: previewEntry.data,
        }
      }
    }
  }

  return {
    manifest,
    document,
    assets: verifiedAssets,
    preview,
    warnings,
  }
}

export type HydratedAssetInfo = {
  src: string
  naturalWidth?: number
  naturalHeight?: number
}

export function hydrateZineDocumentToState(
  document: ZineDocumentV1,
  resolveAsset: (assetId: string) => HydratedAssetInfo
): HydratedZineDocument {
  const elements: Record<string, ZineElement> = {}
  const pageElementIds = PAGE_IDS.reduce(
    (acc, pageId) => {
      acc[pageId] = []
      return acc
    },
    {} as Record<PageId, string[]>
  )
  const pageStyles = PAGE_IDS.reduce(
    (acc, pageId) => {
      acc[pageId] = { ...DEFAULT_PAGE_STYLE }
      return acc
    },
    {} as Record<PageId, PageStyle>
  )

  const usedIds = new Set<string>()
  let collisionCounter = 0

  function claimUniqueId(preferredId: string): string {
    if (!usedIds.has(preferredId)) {
      usedIds.add(preferredId)
      return preferredId
    }

    let candidate = `${preferredId}-${++collisionCounter}`
    while (usedIds.has(candidate)) {
      candidate = `${preferredId}-${++collisionCounter}`
    }
    usedIds.add(candidate)
    return candidate
  }

  for (const page of document.pages) {
    pageStyles[page.id] = { ...page.style }

    for (const rawElement of page.elements) {
      const id = claimUniqueId(rawElement.id)

      if (rawElement.type === 'image') {
        const assetId = parseAssetRef(rawElement.src)
        if (!assetId) {
          throw new FanzineFileError('MISSING_ASSET', `Invalid asset reference on ${id}`)
        }
        const resolved = resolveAsset(assetId)
        const hydrated: ImageElement = {
          ...rawElement,
          id,
          pageId: page.id,
          src: resolved.src,
          naturalWidth: resolved.naturalWidth ?? rawElement.naturalWidth,
          naturalHeight: resolved.naturalHeight ?? rawElement.naturalHeight,
        }
        elements[id] = hydrated
        pageElementIds[page.id].push(id)
        continue
      }

      if (rawElement.type === 'rect' || rawElement.type === 'circle') {
        let nextFillImage: ShapeImageFill | undefined
        if (rawElement.fillImage) {
          const assetId = parseAssetRef(rawElement.fillImage.src)
          if (!assetId) {
            throw new FanzineFileError('MISSING_ASSET', `Invalid fillImage asset ref on ${id}`)
          }
          const resolved = resolveAsset(assetId)
          nextFillImage = {
            ...rawElement.fillImage,
            src: resolved.src,
            naturalWidth: resolved.naturalWidth ?? rawElement.fillImage.naturalWidth,
            naturalHeight: resolved.naturalHeight ?? rawElement.fillImage.naturalHeight,
          }
        }

        const hydrated: FillableShapeElement = {
          ...rawElement,
          id,
          pageId: page.id,
          ...(nextFillImage ? { fillImage: nextFillImage } : {}),
        }
        elements[id] = hydrated
        pageElementIds[page.id].push(id)
        continue
      }

      const hydrated = {
        ...rawElement,
        id,
        pageId: page.id,
      } as ZineElement
      elements[id] = hydrated
      pageElementIds[page.id].push(id)
    }
  }

  return {
    elements,
    pageElementIds,
    pageStyles,
    exportGuides: document.print.guides,
    exportSafeMargins: document.print.safeMargins,
    documentMeta: {
      title: document.metadata.title,
      createdAt: document.metadata.createdAt,
    },
  }
}
