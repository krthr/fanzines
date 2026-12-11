import type { ZineElement, ZineState } from '~/types/zine'
import {
  FANZINE_MIME_TYPE,
  MAX_FANZINE_ARCHIVE_BYTES,
  type FanzinePreviewData,
  type HydratedZineDocument,
  type UnpackedFanzine,
} from '~/types/fanzine_file'
import {
  FanzineFileError,
  buildFanzineFilename,
  hydrateZineDocumentToState,
  packFanzineArchive,
  serializeZineStateToDocument,
  unpackFanzineArchive,
  type HydratedAssetInfo,
} from '~/utils/fanzine_format'

const COVER_PREVIEW_WIDTH_PX = 480
const COVER_PREVIEW_WEBP_QUALITY = 0.82

function decodeDataUrl(dataUrl: string): Uint8Array {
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

async function resolveBrowserAssetBytes(src: string): Promise<Uint8Array> {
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

async function renderCoverPreview(state: ZineState): Promise<FanzinePreviewData | null> {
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

function triggerFanzineDownload(bytes: Uint8Array<ArrayBuffer>, filename: string) {
  const blob = new Blob([bytes], { type: FANZINE_MIME_TYPE })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.display = 'none'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 40_000)
}

export type ExportFanzineResult = {
  filename: string
  bytes: number
  assetCount: number
  elementCount: number
  hasPreview: boolean
}

export async function exportZineToFanzineFile(
  state: ZineState,
  options: { locale?: string; filename?: string } = {}
): Promise<ExportFanzineResult> {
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
  const filename = options.filename ?? buildFanzineFilename(pkg.document.metadata.title)

  triggerFanzineDownload(archiveBytes, filename)

  return {
    filename,
    bytes: archiveBytes.byteLength,
    assetCount: pkg.manifest.assetCount,
    elementCount: pkg.manifest.elementCount,
    hasPreview: Boolean(pkg.preview),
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
    for (const [assetId, asset] of unpacked.assets.entries()) {
      const copy = new Uint8Array(asset.bytes.byteLength)
      copy.set(asset.bytes)
      const blob = new Blob([copy.buffer], { type: asset.mimeType })
      const objectUrl = URL.createObjectURL(blob)
      allocatedUrls.push(objectUrl)

      const dims = await verifyDecodableImage(objectUrl)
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
