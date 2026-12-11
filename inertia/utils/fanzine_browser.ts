import type { ZineElement, ZineState } from '~/types/zine'
import {
  FANZINE_MIME_TYPE,
  MAX_FANZINE_ARCHIVE_BYTES,
  type FanzinePreviewData,
  type HydratedZineDocument,
  type UnpackedFanzine,
} from '~/types/fanzine_file'
import { triggerBlobDownload } from '~/utils/download'
import {
  FanzineFileError,
  buildFanzineFilename,
  detectImageMime,
  hydrateZineDocumentToState,
  packFanzineArchive,
  serializeZineStateToDocument,
  unpackFanzineArchive,
  type HydratedAssetInfo,
} from '~/utils/fanzine_format'
import { loadCachedHtmlImage } from '~/utils/zine_image_cache'

const COVER_PREVIEW_WIDTH_PX = 480
const COVER_PREVIEW_WEBP_QUALITY = 0.82
const MAX_RASTERIZED_LONG_EDGE = 2400

function decodeDataUrl(dataUrl: string): Uint8Array<ArrayBuffer> {
  const commaIndex = dataUrl.indexOf(',')
  if (commaIndex === -1) {
    throw new FanzineFileError('INVALID_ASSET', 'Malformed data: image URL')
  }

  const header = dataUrl.slice(5, commaIndex)
  const payload = dataUrl.slice(commaIndex + 1)

  if (header.toLowerCase().includes(';base64')) {
    const binary = atob(payload)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes
  }

  const decoded = decodeURIComponent(payload)
  const bytes = new Uint8Array(decoded.length)
  for (let i = 0; i < decoded.length; i++) {
    bytes[i] = decoded.charCodeAt(i)
  }
  return bytes
}

function canvasToImageBytes(
  canvas: HTMLCanvasElement,
  mimeType: 'image/png' | 'image/jpeg',
  quality?: number
): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new FanzineFileError('INVALID_ASSET', 'Could not rasterize image asset'))
          return
        }

        void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject)
      },
      mimeType,
      quality
    )
  })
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
      bytes[offset + 2] === 0x45 && // E
      bytes[offset + 3] === 0x78 && // x
      bytes[offset + 4] === 0x69 && // i
      bytes[offset + 5] === 0x66 && // f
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

// Rasterizes editor-accepted images whose raw format isn't in the .fanzine allowlist
// (e.g., SVG, BMP, or Safari HEIC) or bakes EXIF orientation into upright pixels.
async function rasterizeImageSrc(
  src: string,
  mimeType: 'image/png' | 'image/jpeg',
  quality?: number
): Promise<Uint8Array<ArrayBuffer>> {
  const image = await loadCachedHtmlImage(src)
  const sourceWidth = image.naturalWidth || image.width
  const sourceHeight = image.naturalHeight || image.height
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    throw new FanzineFileError('INVALID_ASSET', 'Image has invalid dimensions')
  }

  const longEdge = Math.max(sourceWidth, sourceHeight)
  const scale = longEdge > MAX_RASTERIZED_LONG_EDGE ? MAX_RASTERIZED_LONG_EDGE / longEdge : 1
  const width = Math.max(1, Math.round(sourceWidth * scale))
  const height = Math.max(1, Math.round(sourceHeight * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  try {
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new FanzineFileError('INVALID_ASSET', 'Could not acquire 2D context to rasterize image')
    }
    ctx.drawImage(image, 0, 0, width, height)
    return await canvasToImageBytes(canvas, mimeType, quality)
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

async function fetchRawBrowserAssetBytes(src: string): Promise<Uint8Array<ArrayBuffer>> {
  if (src.startsWith('data:')) {
    return decodeDataUrl(src)
  }

  if (src.startsWith('blob:')) {
    const response = await fetch(src)
    if (!response.ok) {
      throw new FanzineFileError('INVALID_ASSET', 'Could not read local image blob')
    }
    return new Uint8Array(await response.arrayBuffer())
  }

  // Only allow same-origin assets (such as bundled starter /images/... assets).
  let resolvedUrl: URL
  try {
    resolvedUrl = new URL(src, window.location.origin)
  } catch {
    throw new FanzineFileError('INVALID_ASSET', 'Invalid image URL')
  }

  if (resolvedUrl.origin !== window.location.origin) {
    throw new FanzineFileError('INVALID_ASSET', 'External image URLs cannot be bundled')
  }

  const response = await fetch(resolvedUrl.href, { credentials: 'same-origin' })
  if (!response.ok) {
    throw new FanzineFileError(
      'INVALID_ASSET',
      `Could not fetch bundled image ${resolvedUrl.pathname}`
    )
  }

  return new Uint8Array(await response.arrayBuffer())
}

export async function resolveBrowserAssetBytes(src: string): Promise<Uint8Array<ArrayBuffer>> {
  const rawBytes = await fetchRawBrowserAssetBytes(src)
  const mime = detectImageMime(rawBytes)
  if (mime === 'image/jpeg' && hasNonDefaultJpegOrientation(rawBytes)) {
    return rasterizeImageSrc(src, 'image/jpeg', 0.92)
  }
  if (mime) {
    return rawBytes
  }

  return rasterizeImageSrc(src, 'image/png')
}

function canvasToPreviewBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (blob && (blob.type === 'image/webp' || blob.type === 'image/png')) {
          resolve(blob)
          return
        }

        canvas.toBlob((pngBlob) => resolve(pngBlob), 'image/png')
      },
      'image/webp',
      COVER_PREVIEW_WEBP_QUALITY
    )
  })
}

export async function renderCoverPreview(state: ZineState): Promise<FanzinePreviewData | null> {
  if (typeof window === 'undefined') return null

  const coverElements = state.pageElementIds['front-cover']
    .map((id) => state.elements[id])
    .filter((element): element is ZineElement => Boolean(element))

  try {
    const { renderPageCanvas } = await import('~/utils/render_page')
    const canvas = await renderPageCanvas(coverElements, {
      width: COVER_PREVIEW_WIDTH_PX,
      pixelRatio: 1,
      pageStyle: state.pageStyles['front-cover'],
    })
    if (!canvas) return null

    try {
      const blob = await canvasToPreviewBlob(canvas)
      if (!blob) return null

      const bytes = new Uint8Array(await blob.arrayBuffer())
      if (blob.type === 'image/webp') {
        return {
          path: 'preview/cover.webp',
          mimeType: 'image/webp',
          bytes,
        }
      }

      return {
        path: 'preview/cover.png',
        mimeType: 'image/png',
        bytes,
      }
    } finally {
      canvas.width = 0
      canvas.height = 0
    }
  } catch {
    return null
  }
}

export type ExportFanzineResult = {
  filename: string
  bytes: number
  assetCount: number
  elementCount: number
  hasPreview: boolean
}

export async function packZineStateToBytes(
  state: ZineState,
  options: { locale?: string } = {}
): Promise<{
  bytes: Uint8Array<ArrayBuffer>
  filename: string
  assetCount: number
  elementCount: number
  hasPreview: boolean
}> {
  if (typeof window === 'undefined') {
    throw new FanzineFileError('INVALID_ARCHIVE', 'Export is only available in the browser')
  }

  const preview = await renderCoverPreview(state)
  const pkg = await serializeZineStateToDocument(state, resolveBrowserAssetBytes, {
    title: state.documentMeta?.title,
    createdAt: state.documentMeta?.createdAt,
    locale: options.locale,
    preview,
  })
  const archiveBytes = await packFanzineArchive(pkg)
  const filename = buildFanzineFilename(pkg.document.metadata.title)

  return {
    bytes: archiveBytes,
    filename,
    assetCount: pkg.manifest.assetCount,
    elementCount: pkg.manifest.elementCount,
    hasPreview: Boolean(pkg.preview),
  }
}

export async function exportZineToFanzineFile(
  state: ZineState,
  options: { locale?: string; filename?: string } = {}
): Promise<ExportFanzineResult> {
  const packed = await packZineStateToBytes(state, { locale: options.locale })
  const filename = options.filename ?? packed.filename

  triggerBlobDownload(new Blob([packed.bytes], { type: FANZINE_MIME_TYPE }), filename)

  return {
    filename,
    bytes: packed.bytes.byteLength,
    assetCount: packed.assetCount,
    elementCount: packed.elementCount,
    hasPreview: packed.hasPreview,
  }
}

export async function readFanzineFromFile(file: File): Promise<UnpackedFanzine> {
  if (file.size > MAX_FANZINE_ARCHIVE_BYTES) {
    throw new FanzineFileError('FILE_TOO_LARGE', 'The selected .fanzine file is too large')
  }

  const buffer = await file.arrayBuffer()
  return unpackFanzineArchive(new Uint8Array(buffer))
}

function verifyDecodableImage(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      if (image.naturalWidth <= 0 || image.naturalHeight <= 0) {
        reject(new FanzineFileError('INVALID_ASSET', 'Decoded image has invalid dimensions'))
        return
      }
      resolve({ width: image.naturalWidth, height: image.naturalHeight })
    }
    image.onerror = () => {
      reject(new FanzineFileError('INVALID_ASSET', 'Embedded image could not be decoded'))
    }
    image.src = src
  })
}

export async function hydrateUnpackedFanzineInBrowser(
  unpacked: UnpackedFanzine
): Promise<HydratedZineDocument> {
  const allocatedUrls: string[] = []
  const resolvedAssets = new Map<string, HydratedAssetInfo>()

  try {
    const entries = Array.from(unpacked.assets.entries())
    const prepared = entries.map(([assetId, asset]) => {
      const blob = new Blob([asset.bytes], { type: asset.mimeType })
      const objectUrl = URL.createObjectURL(blob)
      allocatedUrls.push(objectUrl)
      return { assetId, objectUrl }
    })

    const decoded = await Promise.all(
      prepared.map(async ({ assetId, objectUrl }) => {
        const dims = await verifyDecodableImage(objectUrl)
        return { assetId, objectUrl, dims }
      })
    )

    for (const { assetId, objectUrl, dims } of decoded) {
      resolvedAssets.set(assetId, {
        src: objectUrl,
        naturalWidth: dims.width,
        naturalHeight: dims.height,
      })
    }

    return hydrateZineDocumentToState(unpacked.document, (assetId) => {
      const resolved = resolvedAssets.get(assetId)
      if (!resolved) {
        throw new FanzineFileError('MISSING_ASSET', `Hydrated asset missing for ${assetId}`)
      }
      return resolved
    })
  } catch (error) {
    for (const url of allocatedUrls) {
      URL.revokeObjectURL(url)
    }
    throw error
  }
}
