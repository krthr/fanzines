import {
  MAX_ZINE_LOCALE_LENGTH,
  MAX_ZINE_TITLE_LENGTH,
  ZINE_ASSET_PATH_PATTERN,
  ZineDocumentParseError,
  ZineDocumentParser,
} from '../../shared/fanzine/document.js'
import { ASSET_MIME_TO_EXT, ImageMimeSniffer } from '../../shared/fanzine/image_mime.js'
import {
  DEFAULT_PAGE_STYLE,
  FONT_OPTIONS,
  PAGE_IDS,
  PAGE_TEXTURES,
  isFillableShapeElement,
  type FillableShapeElement,
  type FontOption,
  type ImageElement,
  type PageId,
  type PageStyle,
  type ShapeImageFill,
  type ZineElement,
  type ZineState,
} from '../types/zine.js'
import {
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

export function detectImageMime(bytes: Uint8Array): AllowedAssetMimeType | null {
  return ImageMimeSniffer.detect(bytes)
}

export function formatAssetRef(assetId: string): string {
  return ZineDocumentParser.formatAssetRef(assetId)
}

export function parseAssetRef(src: string): string | null {
  return ZineDocumentParser.parseAssetRef(src)
}

export function sanitizeBasename(rawName?: unknown): string | undefined {
  return ZineDocumentParser.sanitizeBasename(rawName)
}

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder('utf-8', { fatal: true })

const PREVIEW_PATH_PATTERN = /^preview\/cover\.(webp|png)$/

const FONT_SET = new Set<string>(FONT_OPTIONS)
const PAGE_TEXTURE_SET = new Set<string>(PAGE_TEXTURES)
const ZINE_FORMAT_SET = new Set<string>(ZINE_FORMATS)
const ZINE_PAPER_SIZE_SET = new Set<string>(ZINE_PAPER_SIZES)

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
  return ASSET_MIME_TO_EXT[mimeType]
}

export type AssetSourceResolver = (src: string) => Promise<Uint8Array<ArrayBuffer>>

export type ZineStateAssetResolver = (
  src: string,
  meta: { naturalWidth?: number; naturalHeight?: number; fileName?: string }
) => Promise<ZineAssetRecord>

export type BuildZineDocumentOptions = {
  title?: string
  createdAt?: string | null
  updatedAt?: string
  locale?: string
}

export type SerializeZineDocumentOptions = BuildZineDocumentOptions & {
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

export async function buildZineDocumentFromState(
  state: ZineState,
  resolveAsset: ZineStateAssetResolver,
  options: BuildZineDocumentOptions = {}
): Promise<{ document: ZineDocumentV1; elementCount: number }> {
  const nowIso = options.updatedAt ?? new Date().toISOString()
  const title = (options.title ?? state.documentMeta?.title ?? '')
    .trim()
    .slice(0, MAX_ZINE_TITLE_LENGTH)
  const createdAt = options.createdAt ?? state.documentMeta?.createdAt ?? nowIso
  const rawLocale = typeof options.locale === 'string' ? options.locale.trim() : ''

  const assetRecords: Record<string, ZineAssetRecord> = {}

  async function registerImageAsset(
    src: string,
    meta: { naturalWidth?: number; naturalHeight?: number; fileName?: string }
  ): Promise<string> {
    const record = await resolveAsset(src, meta)
    if (!Object.hasOwn(assetRecords, record.id)) {
      assetRecords[record.id] = record
    }
    return formatAssetRef(record.id)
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
      ...(rawLocale.length > 0 && rawLocale.length <= MAX_ZINE_LOCALE_LENGTH
        ? { locale: rawLocale }
        : {}),
    },
    print: {
      guides: Boolean(state.exportGuides),
      safeMargins: state.exportSafeMargins !== false,
    },
    pages,
    assets: assetRecords,
  }

  return { document, elementCount }
}

export async function serializeZineStateToDocument(
  state: ZineState,
  resolveAssetBytes: AssetSourceResolver,
  options: SerializeZineDocumentOptions = {}
): Promise<SerializedFanzinePackage> {
  const srcToRecord = new Map<string, ZineAssetRecord>()
  const assetBinaries = new Map<string, FanzineAssetData>()

  const { document, elementCount } = await buildZineDocumentFromState(
    state,
    async (src, meta) => {
      const existing = srcToRecord.get(src)
      if (existing) {
        return existing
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
      const ext = getCanonicalAssetExtension(mimeType)
      const path = `assets/${assetId}.${ext}`

      if (!assetBinaries.has(assetId)) {
        assetBinaries.set(assetId, {
          id: assetId,
          path,
          mimeType,
          bytes: rawBytes,
        })
      }

      const safeFileName = sanitizeBasename(meta.fileName)
      const record: ZineAssetRecord = {
        id: assetId,
        path,
        mimeType,
        bytes: rawBytes.byteLength,
        ...(meta.naturalWidth && meta.naturalWidth > 0 ? { naturalWidth: meta.naturalWidth } : {}),
        ...(meta.naturalHeight && meta.naturalHeight > 0
          ? { naturalHeight: meta.naturalHeight }
          : {}),
        ...(safeFileName ? { fileName: safeFileName } : {}),
      }
      srcToRecord.set(src, record)
      return record
    },
    options
  )

  const preview = options.preview ?? null
  const manifest: FanzineManifestV1 = {
    containerVersion: FANZINE_CONTAINER_VERSION,
    schemaVersion: FANZINE_SCHEMA_VERSION,
    type: FANZINE_MIME_TYPE,
    app: { name: 'fanzines.app' },
    entry: 'zine.json',
    preview: preview ? preview.path : null,
    title: document.metadata.title,
    format: document.format,
    paperSize: document.paperSize,
    pageCount: document.pages.length,
    elementCount,
    assetCount: assetBinaries.size,
    createdAt: document.metadata.createdAt,
    updatedAt: document.metadata.updatedAt,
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
    title: typeof raw.title === 'string' ? raw.title.trim().slice(0, MAX_ZINE_TITLE_LENGTH) : '',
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

// Version-dispatch seam for future schema migrations (e.g., v1 -> v2).
export function migrateZineDocument(
  raw: unknown,
  warnings: FanzineImportWarning[] = [],
  seenWarnings: Set<string> = new Set()
): { document: ZineDocumentV1; referencedAssetIds: Set<string> } {
  try {
    const parsed = ZineDocumentParser.parse<FontOption>(raw, {
      maxElementCount: MAX_FANZINE_ELEMENT_COUNT,
      resolveFontFamily: (fontFamily) => {
        if (FONT_SET.has(fontFamily)) {
          return fontFamily as FontOption
        }
        addUniqueWarning(warnings, seenWarnings, { code: 'UNKNOWN_FONT', value: fontFamily })
        return DEFAULT_TEXT_FONT
      },
      onWarning: (warning) => {
        addUniqueWarning(warnings, seenWarnings, warning)
      },
    })

    return {
      document: parsed.document,
      referencedAssetIds: parsed.referencedAssetIds,
    }
  } catch (error) {
    if (error instanceof ZineDocumentParseError) {
      throw new FanzineFileError(error.code, error.message)
    }
    throw error
  }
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
    ZINE_ASSET_PATH_PATTERN.test(path) ||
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
