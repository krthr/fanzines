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
import { PAGE_H, PAGE_W, mapPages } from './zine_layout.js'
import {
  ZipArchiveError,
  createCompressedZipArchive,
  readZipArchive,
  type ZipWriteEntry,
} from './zip.js'

export const detectImageMime = (bytes: Uint8Array): AllowedAssetMimeType | null =>
  ImageMimeSniffer.detect(bytes)
export const formatAssetRef = (assetId: string): string =>
  ZineDocumentParser.formatAssetRef(assetId)
export const parseAssetRef = (src: string): string | null => ZineDocumentParser.parseAssetRef(src)
export const sanitizeBasename = (rawName?: unknown): string | undefined =>
  ZineDocumentParser.sanitizeBasename(rawName)
export const getCanonicalAssetExtension = (mimeType: AllowedAssetMimeType): string =>
  ASSET_MIME_TO_EXT[mimeType]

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
  return (
    file.type === FANZINE_MIME_TYPE || file.name.trim().toLowerCase().endsWith(FANZINE_EXTENSION)
  )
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

  if (!normalized) return fallback.endsWith(extension) ? fallback : `${fallback}${extension}`
  return `${normalized}${extension}`
}

export const buildFanzineFilename = (
  title?: string | null,
  fallbackFilename: string = FANZINE_DEFAULT_FILENAME
): string => buildZineFilename(title, FANZINE_EXTENSION, fallbackFilename)

export function hasNonDefaultJpegOrientation(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 14 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = 2
  while (offset + 4 <= bytes.byteLength && bytes[offset] === 0xff) {
    while (offset < bytes.byteLength && bytes[offset] === 0xff) offset += 1
    if (offset >= bytes.byteLength) break
    const marker = bytes[offset++]
    if (marker === 0xda || marker === 0xd9) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    if (offset + 2 > bytes.byteLength) break

    const segmentLength = view.getUint16(offset, false)
    const segmentEnd = offset + segmentLength
    if (segmentLength < 2 || segmentEnd > bytes.byteLength) break

    if (
      marker === 0xe1 &&
      segmentLength >= 16 &&
      view.getUint32(offset + 2, false) === 0x45786966 &&
      view.getUint16(offset + 6, false) === 0
    ) {
      const tiffStart = offset + 8
      const isLE = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49
      const isBE = bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d
      if ((isLE || isBE) && view.getUint16(tiffStart + 2, isLE) === 42) {
        const ifdStart = tiffStart + view.getUint32(tiffStart + 4, isLE)
        if (ifdStart + 2 <= segmentEnd) {
          const entryCount = view.getUint16(ifdStart, isLE)
          for (let i = 0; i < entryCount; i++) {
            const entryOffset = ifdStart + 2 + i * 12
            if (entryOffset + 12 > segmentEnd) break
            if (view.getUint16(entryOffset, isLE) === 0x0112) {
              const orientation = view.getUint16(entryOffset + 8, isLE)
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
  const copy = { ...element } as Omit<T, 'pageId'> & { pageId?: unknown }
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

  async function serializeImageFields(img: ShapeImageFill): Promise<ShapeImageFill> {
    const record = await resolveAsset(img.src, {
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      fileName: img.fileName,
    })
    if (!Object.hasOwn(assetRecords, record.id)) assetRecords[record.id] = record
    const fileName = sanitizeBasename(img.fileName)
    return {
      src: formatAssetRef(record.id),
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      ...(fileName ? { fileName } : {}),
      ...(img.filter ? { filter: img.filter } : {}),
      ...(img.risographColor ? { risographColor: img.risographColor } : {}),
    }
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
    for (const id of state.pageElementIds[pageId] ?? []) {
      const element = state.elements[id]
      if (!element) continue
      elementCount += 1

      if (element.type === 'image') {
        const serialized = { ...omitPageId(element), ...(await serializeImageFields(element)) }
        if (serialized.fileName === undefined) delete serialized.fileName
        if (serialized.filter === undefined) delete serialized.filter
        if (serialized.risographColor === undefined) delete serialized.risographColor
        elements.push(serialized)
        continue
      }

      if (isFillableShapeElement(element)) {
        const { fillImage, ...rest } = omitPageId(element)
        elements.push(
          (fillImage
            ? { ...rest, fillImage: await serializeImageFields(fillImage) }
            : rest) as ZineDocumentElement
        )
        continue
      }

      elements.push(omitPageId(element) as ZineDocumentElement)
    }
    pages.push({ id: pageId, style, elements })
  }

  return {
    elementCount,
    document: {
      schemaVersion: FANZINE_SCHEMA_VERSION,
      format: 'mini-8',
      paperSize: 'a4',
      pageUnits: { width: PAGE_W, height: PAGE_H },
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
    },
  }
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
      if (existing) return existing

      const rawBytes = await resolveAssetBytes(src)
      if (rawBytes.byteLength === 0 || rawBytes.byteLength > MAX_FANZINE_ASSET_BYTES) {
        throw new FanzineFileError('INVALID_ASSET', 'Image asset exceeds allowed size or is empty')
      }

      const mimeType = detectImageMime(rawBytes)
      if (!mimeType) {
        throw new FanzineFileError('INVALID_ASSET', 'Unsupported or invalid image asset format')
      }

      const assetId = await sha256Hex(rawBytes)
      const path = `assets/${assetId}.${getCanonicalAssetExtension(mimeType)}`
      if (!assetBinaries.has(assetId)) {
        assetBinaries.set(assetId, { id: assetId, path, mimeType, bytes: rawBytes })
      }

      const fileName = sanitizeBasename(meta.fileName)
      const record: ZineAssetRecord = {
        id: assetId,
        path,
        mimeType,
        bytes: rawBytes.byteLength,
        ...(meta.naturalWidth && meta.naturalWidth > 0 ? { naturalWidth: meta.naturalWidth } : {}),
        ...(meta.naturalHeight && meta.naturalHeight > 0
          ? { naturalHeight: meta.naturalHeight }
          : {}),
        ...(fileName ? { fileName } : {}),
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
    preview: preview?.path ?? null,
    title: document.metadata.title,
    format: document.format,
    paperSize: document.paperSize,
    pageCount: document.pages.length,
    elementCount,
    assetCount: assetBinaries.size,
    createdAt: document.metadata.createdAt,
    updatedAt: document.metadata.updatedAt,
  }

  return { manifest, document, assets: assetBinaries, preview }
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
    ...Array.from(pkg.assets.values())
      .sort((a, b) => a.path.localeCompare(b.path))
      .map((asset) => ({ name: asset.path, data: asset.bytes, compress: false })),
    ...(pkg.preview ? [{ name: pkg.preview.path, data: pkg.preview.bytes, compress: false }] : []),
  ]
  return createCompressedZipArchive(entries, modifiedAt)
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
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

  for (const [key, max] of [
    ['containerVersion', FANZINE_CONTAINER_VERSION],
    ['schemaVersion', FANZINE_SCHEMA_VERSION],
  ] as const) {
    const val = raw[key]
    if (!Number.isInteger(val) || (val as number) < 1) {
      throw new FanzineFileError('INVALID_MANIFEST', `Invalid ${key} in manifest.json`)
    }
    if ((val as number) > max) {
      throw new FanzineFileError('UNSUPPORTED_VERSION', `Unsupported ${key} ${val}`)
    }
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

  const nowIso = new Date().toISOString()
  const nonNegInt = (value: unknown, fallback: number) =>
    Number.isInteger(value) && (value as number) >= 0 ? (value as number) : fallback

  return {
    containerVersion: 1,
    schemaVersion: 1,
    type: FANZINE_MIME_TYPE,
    app: { name: 'fanzines.app' },
    entry: 'zine.json',
    preview:
      raw.preview === 'preview/cover.webp' || raw.preview === 'preview/cover.png'
        ? raw.preview
        : null,
    title: typeof raw.title === 'string' ? raw.title.trim().slice(0, MAX_ZINE_TITLE_LENGTH) : '',
    format: format as ZineFormat,
    paperSize: paperSize as ZinePaperSize,
    pageCount: nonNegInt(raw.pageCount, PAGE_IDS.length),
    elementCount: nonNegInt(raw.elementCount, 0),
    assetCount: nonNegInt(raw.assetCount, 0),
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : nowIso,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : nowIso,
  }
}

// Version-dispatch seam for future schema migrations (e.g., v1 -> v2).
export function migrateZineDocument(
  raw: unknown,
  warnings: FanzineImportWarning[] = [],
  seenWarnings: Set<string> = new Set()
): { document: ZineDocumentV1; referencedAssetIds: Set<string> } {
  const pushWarning = (warning: FanzineImportWarning) => {
    const key = `${warning.code}:${warning.value}`
    if (seenWarnings.has(key)) return
    seenWarnings.add(key)
    warnings.push(warning)
  }

  try {
    const parsed = ZineDocumentParser.parse<FontOption>(raw, {
      maxElementCount: MAX_FANZINE_ELEMENT_COUNT,
      resolveFontFamily: (fontFamily) => {
        if (FONT_SET.has(fontFamily)) return fontFamily as FontOption
        pushWarning({ code: 'UNKNOWN_FONT', value: fontFamily })
        return DEFAULT_TEXT_FONT
      },
      onWarning: pushWarning,
    })
    return { document: parsed.document, referencedAssetIds: parsed.referencedAssetIds }
  } catch (error) {
    if (error instanceof ZineDocumentParseError) {
      throw new FanzineFileError(error.code, error.message)
    }
    throw error
  }
}

function mapZipError(error: unknown): FanzineFileError {
  if (error instanceof FanzineFileError) return error
  if (error instanceof ZipArchiveError) {
    const code: FanzineFileErrorCode =
      error.code === 'ARCHIVE_TOO_LARGE'
        ? 'FILE_TOO_LARGE'
        : error.code === 'UNSAFE_PATH'
          ? 'UNSAFE_PATH'
          : error.code === 'ENTRY_LIMIT_EXCEEDED' ||
              error.code === 'UNCOMPRESSED_LIMIT_EXCEEDED' ||
              error.code === 'COMPRESSION_RATIO_EXCEEDED'
            ? 'ARCHIVE_LIMIT_EXCEEDED'
            : 'INVALID_ARCHIVE'
    return new FanzineFileError(code, error.message)
  }
  return new FanzineFileError('INVALID_ARCHIVE', 'Failed to read .fanzine archive')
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
      maxEntryUncompressedBytesForPath: (path) =>
        path === 'manifest.json' || path === 'zine.json'
          ? MAX_FANZINE_JSON_BYTES
          : PREVIEW_PATH_PATTERN.test(path)
            ? MAX_FANZINE_PREVIEW_BYTES
            : MAX_FANZINE_ASSET_BYTES,
      shouldReadEntry: (path) =>
        path === 'manifest.json' ||
        path === 'zine.json' ||
        ZINE_ASSET_PATH_PATTERN.test(path) ||
        PREVIEW_PATH_PATTERN.test(path),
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
  const { document, referencedAssetIds } = migrateZineDocument(
    parseJsonBytes(documentEntry.data, 'INVALID_DOCUMENT', 'zine.json'),
    warnings
  )

  if (document.format !== manifest.format || document.paperSize !== manifest.paperSize) {
    throw new FanzineFileError(
      'INVALID_MANIFEST',
      'manifest.json format/paperSize does not match zine.json'
    )
  }

  const verifiedAssets = new Map<string, FanzineAssetData>()
  for (const assetId of referencedAssetIds) {
    const record = Object.hasOwn(document.assets, assetId) ? document.assets[assetId] : undefined
    if (!record)
      throw new FanzineFileError('MISSING_ASSET', `Asset metadata missing for ${assetId}`)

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
    if ((await sha256Hex(entry.data)) !== assetId) {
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
  const previewEntry = manifest.preview ? byPath.get(manifest.preview) : undefined
  if (manifest.preview && previewEntry) {
    const previewMime = detectImageMime(previewEntry.data)
    if (previewMime === 'image/webp' || previewMime === 'image/png') {
      preview = { path: manifest.preview, mimeType: previewMime, bytes: previewEntry.data }
    }
  }

  return { manifest, document, assets: verifiedAssets, preview, warnings }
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
  const pageElementIds = mapPages<string[]>(() => [])
  const pageStyles = mapPages<PageStyle>(() => ({ ...DEFAULT_PAGE_STYLE }))
  const usedIds = new Set<string>()
  let collisionCounter = 0

  const claimUniqueId = (preferredId: string): string => {
    let candidate = preferredId
    while (usedIds.has(candidate)) candidate = `${preferredId}-${++collisionCounter}`
    usedIds.add(candidate)
    return candidate
  }

  const hydrateImage = <T extends { src: string; naturalWidth: number; naturalHeight: number }>(
    source: T,
    errorLabel: string
  ): T => {
    const assetId = parseAssetRef(source.src)
    if (!assetId) throw new FanzineFileError('MISSING_ASSET', errorLabel)
    const resolved = resolveAsset(assetId)
    return {
      ...source,
      src: resolved.src,
      naturalWidth: resolved.naturalWidth ?? source.naturalWidth,
      naturalHeight: resolved.naturalHeight ?? source.naturalHeight,
    }
  }

  for (const page of document.pages) {
    pageStyles[page.id] = { ...page.style }
    for (const rawElement of page.elements) {
      const id = claimUniqueId(rawElement.id)
      let hydrated: ZineElement
      if (rawElement.type === 'image') {
        hydrated = {
          ...hydrateImage(rawElement, `Invalid asset reference on ${id}`),
          id,
          pageId: page.id,
        } as ImageElement
      } else if (rawElement.type === 'rect' || rawElement.type === 'circle') {
        hydrated = {
          ...rawElement,
          id,
          pageId: page.id,
          ...(rawElement.fillImage
            ? {
                fillImage: hydrateImage(
                  rawElement.fillImage,
                  `Invalid fillImage asset ref on ${id}`
                ),
              }
            : {}),
        } as FillableShapeElement
      } else {
        hydrated = { ...rawElement, id, pageId: page.id } as ZineElement
      }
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
    documentMeta: { title: document.metadata.title, createdAt: document.metadata.createdAt },
  }
}
