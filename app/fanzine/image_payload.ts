// flow-allow cryptography.md: the .fanzine container specification requires SHA-256 hex digests for content-addressed asset://<sha256> identifiers
import { createHash } from 'node:crypto'
import InvalidZinePayloadException from '#exceptions/invalid_zine_payload_exception'
import {
  ALLOWED_ASSET_MIME_TYPES,
  MAX_IMAGE_EDGE_PX,
  MAX_IMAGE_PIXELS,
  MAX_SINGLE_ASSET_BYTES,
  type AllowedAssetMimeType,
} from '#values/zine_limits'

const MIME_TO_EXT: Record<AllowedAssetMimeType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
}

const PNG_METADATA_CHUNKS = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt'])
const WEBP_METADATA_CHUNKS = new Set(['EXIF', 'XMP '])

export default class ImagePayload {
  readonly #bytes: Uint8Array
  readonly #mimeType: AllowedAssetMimeType
  readonly #dimensions: { width: number; height: number } | null
  #sha256: string | null = null

  private constructor(
    bytes: Uint8Array,
    mimeType: AllowedAssetMimeType,
    dimensions: { width: number; height: number } | null
  ) {
    this.#bytes = bytes
    this.#mimeType = mimeType
    this.#dimensions = dimensions
  }

  static fromBytes(
    rawBytes: Uint8Array,
    options: {
      maxBytes?: number
      allowedMimeTypes?: readonly string[]
      maxEdgePx?: number
      maxPixels?: number
    } = {}
  ): ImagePayload {
    const maxBytes = options.maxBytes ?? MAX_SINGLE_ASSET_BYTES
    const allowedMimeTypes = options.allowedMimeTypes ?? ALLOWED_ASSET_MIME_TYPES
    const maxEdgePx = options.maxEdgePx ?? MAX_IMAGE_EDGE_PX
    const maxPixels = options.maxPixels ?? MAX_IMAGE_PIXELS

    if (rawBytes.byteLength === 0 || rawBytes.byteLength > maxBytes) {
      throw new InvalidZinePayloadException('Image exceeds the allowed size limit or is empty')
    }

    const mimeType = ImagePayload.#detectMime(rawBytes)
    if (!mimeType || !allowedMimeTypes.includes(mimeType)) {
      throw new InvalidZinePayloadException('Unsupported or invalid raster image format')
    }

    const dimensions = ImagePayload.#readDimensions(rawBytes, mimeType)
    if (
      !dimensions ||
      dimensions.width <= 0 ||
      dimensions.height <= 0 ||
      dimensions.width > maxEdgePx ||
      dimensions.height > maxEdgePx ||
      dimensions.width * dimensions.height > maxPixels
    ) {
      throw new InvalidZinePayloadException(
        dimensions ? 'Image dimensions exceed safe limits' : 'Could not verify image dimensions'
      )
    }

    return new ImagePayload(rawBytes, mimeType, dimensions)
  }

  stripMetadata(): ImagePayload {
    let cleaned: Uint8Array = this.#bytes
    if (this.#mimeType === 'image/jpeg') {
      cleaned = ImagePayload.#stripJpegMetadata(this.#bytes)
    } else if (this.#mimeType === 'image/png') {
      cleaned = ImagePayload.#stripPngMetadata(this.#bytes)
    } else if (this.#mimeType === 'image/webp') {
      cleaned = ImagePayload.#stripWebpMetadata(this.#bytes)
    }

    if (cleaned === this.#bytes) {
      return this
    }

    return new ImagePayload(cleaned, this.#mimeType, this.#dimensions)
  }

  sha256(): string {
    if (!this.#sha256) {
      this.#sha256 = createHash('sha256').update(this.#bytes).digest('hex')
    }
    return this.#sha256
  }

  mimeType(): AllowedAssetMimeType {
    return this.#mimeType
  }

  extension(): string {
    return MIME_TO_EXT[this.#mimeType]
  }

  bytes(): Uint8Array {
    return this.#bytes
  }

  byteLength(): number {
    return this.#bytes.byteLength
  }

  dimensions(): { width: number; height: number } | null {
    return this.#dimensions
  }

  static #readAscii(bytes: Uint8Array, start: number, length: number): string {
    let result = ''
    for (let i = start; i < start + length && i < bytes.byteLength; i++) {
      result += String.fromCharCode(bytes[i])
    }
    return result
  }

  static #detectMime(bytes: Uint8Array): AllowedAssetMimeType | null {
    if (bytes.byteLength < 12) return null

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

    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg'
    }

    if (
      ImagePayload.#readAscii(bytes, 0, 4) === 'RIFF' &&
      ImagePayload.#readAscii(bytes, 8, 4) === 'WEBP'
    ) {
      return 'image/webp'
    }

    const gifHeader = ImagePayload.#readAscii(bytes, 0, 6)
    if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') {
      return 'image/gif'
    }

    if (bytes.byteLength >= 16 && ImagePayload.#readAscii(bytes, 4, 4) === 'ftyp') {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      const boxSize = Math.min(view.getUint32(0, false), bytes.byteLength)
      if (boxSize >= 16) {
        const majorBrand = ImagePayload.#readAscii(bytes, 8, 4)
        if (majorBrand === 'avif' || majorBrand === 'avis') {
          return 'image/avif'
        }
        for (let offset = 16; offset + 4 <= boxSize; offset += 4) {
          const brand = ImagePayload.#readAscii(bytes, offset, 4)
          if (brand === 'avif' || brand === 'avis') {
            return 'image/avif'
          }
        }
      }
    }

    return null
  }

  static #readDimensions(
    bytes: Uint8Array,
    mimeType: AllowedAssetMimeType
  ): { width: number; height: number } | null {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

    if (mimeType === 'image/png' && bytes.byteLength >= 24) {
      if (ImagePayload.#readAscii(bytes, 12, 4) !== 'IHDR') return null
      return {
        width: view.getUint32(16, false),
        height: view.getUint32(20, false),
      }
    }

    if (mimeType === 'image/gif' && bytes.byteLength >= 10) {
      return {
        width: view.getUint16(6, true),
        height: view.getUint16(8, true),
      }
    }

    if (mimeType === 'image/jpeg') {
      let offset = 2
      while (offset + 4 <= bytes.byteLength) {
        if (bytes[offset] !== 0xff) {
          offset += 1
          continue
        }
        while (offset < bytes.byteLength && bytes[offset] === 0xff) {
          offset += 1
        }
        if (offset >= bytes.byteLength) break
        const marker = bytes[offset]
        offset += 1

        if (marker === 0xd9 || marker === 0xda) break
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
        if (offset + 2 > bytes.byteLength) break

        const segmentLength = view.getUint16(offset, false)
        if (segmentLength < 2 || offset + segmentLength > bytes.byteLength) break

        const isSof =
          (marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf)

        if (isSof && segmentLength >= 7) {
          return {
            height: view.getUint16(offset + 3, false),
            width: view.getUint16(offset + 5, false),
          }
        }

        offset += segmentLength
      }
      return null
    }

    if (mimeType === 'image/webp' && bytes.byteLength >= 25) {
      const chunk = ImagePayload.#readAscii(bytes, 12, 4)
      if (chunk === 'VP8X' && bytes.byteLength >= 30) {
        const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16))
        const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16))
        return { width, height }
      }
      if (chunk === 'VP8 ' && bytes.byteLength >= 30) {
        return {
          width: view.getUint16(26, true) & 0x3fff,
          height: view.getUint16(28, true) & 0x3fff,
        }
      }
      if (chunk === 'VP8L' && bytes.byteLength >= 25) {
        const bits = view.getUint32(21, true)
        return {
          width: (bits & 0x3fff) + 1,
          height: ((bits >> 14) & 0x3fff) + 1,
        }
      }
    }

    if (mimeType === 'image/avif') {
      return ImagePayload.#readAvifDimensions(bytes, view)
    }

    return null
  }

  static #readAvifDimensions(
    bytes: Uint8Array,
    view: DataView
  ): { width: number; height: number } | null {
    const findMaxIspe = (start: number, end: number): { width: number; height: number } | null => {
      let best: { width: number; height: number } | null = null
      let offset = start

      while (offset + 8 <= end) {
        let boxSize = view.getUint32(offset, false)
        const boxType = ImagePayload.#readAscii(bytes, offset + 4, 4)
        let headerSize = 8

        if (boxSize === 1) {
          if (offset + 16 > end) break
          const hi = view.getUint32(offset + 8, false)
          const lo = view.getUint32(offset + 12, false)
          boxSize = hi * 0x100000000 + lo
          headerSize = 16
        } else if (boxSize === 0) {
          boxSize = end - offset
        }

        if (boxSize < headerSize || offset + boxSize > end) break
        const bodyStart = offset + headerSize
        const boxEnd = offset + boxSize

        if (boxType === 'ispe' && bodyStart + 12 <= boxEnd) {
          const width = view.getUint32(bodyStart + 4, false)
          const height = view.getUint32(bodyStart + 8, false)
          if (width === 0 || height === 0) {
            return { width: 0, height: 0 }
          }
          if (!best) {
            best = { width, height }
          } else {
            best = {
              width: Math.max(best.width, width),
              height: Math.max(best.height, height),
            }
          }
        } else if (boxType === 'meta' && bodyStart + 4 <= boxEnd) {
          const nested = findMaxIspe(bodyStart + 4, boxEnd)
          if (nested) {
            if (nested.width === 0 || nested.height === 0) return nested
            best = best
              ? {
                  width: Math.max(best.width, nested.width),
                  height: Math.max(best.height, nested.height),
                }
              : nested
          }
        } else if (boxType === 'iprp' || boxType === 'ipco') {
          const nested = findMaxIspe(bodyStart, boxEnd)
          if (nested) {
            if (nested.width === 0 || nested.height === 0) return nested
            best = best
              ? {
                  width: Math.max(best.width, nested.width),
                  height: Math.max(best.height, nested.height),
                }
              : nested
          }
        }

        offset = boxEnd
      }

      return best
    }

    return findMaxIspe(0, bytes.byteLength)
  }

  // Losslessly strips APP1 (EXIF/GPS/XMP), APP13 (IPTC), and COM segments from JPEG.
  static #stripJpegMetadata(bytes: Uint8Array): Uint8Array {
    if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
      return bytes
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const parts: Uint8Array[] = [bytes.subarray(0, 2)]
    let offset = 2
    let strippedAny = false

    while (offset < bytes.byteLength) {
      if (bytes[offset] !== 0xff) {
        parts.push(bytes.subarray(offset))
        break
      }

      const markerStart = offset
      while (offset < bytes.byteLength && bytes[offset] === 0xff) {
        offset += 1
      }
      if (offset >= bytes.byteLength) {
        parts.push(bytes.subarray(markerStart))
        break
      }

      const marker = bytes[offset]
      offset += 1

      // Start of Scan (SOS) or EOI: copy the remainder verbatim (compressed scan data).
      if (marker === 0xda || marker === 0xd9) {
        parts.push(bytes.subarray(markerStart))
        break
      }

      // Standalone markers without length
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        parts.push(bytes.subarray(markerStart, offset))
        continue
      }

      if (offset + 2 > bytes.byteLength) {
        parts.push(bytes.subarray(markerStart))
        break
      }

      const segmentLength = view.getUint16(offset, false)
      const segmentEnd = offset + segmentLength
      if (segmentLength < 2 || segmentEnd > bytes.byteLength) {
        parts.push(bytes.subarray(markerStart))
        break
      }

      // Strip APP1 (0xE1: EXIF/GPS/XMP), APP13 (0xED: IPTC), COM (0xFE: comment)
      if (marker === 0xe1 || marker === 0xed || marker === 0xfe) {
        strippedAny = true
      } else {
        parts.push(bytes.subarray(markerStart, segmentEnd))
      }

      offset = segmentEnd
    }

    if (!strippedAny) return bytes
    return ImagePayload.#concat(parts)
  }

  // Losslessly strips PNG metadata chunks (eXIf, tEXt, zTXt, iTXt).
  static #stripPngMetadata(bytes: Uint8Array): Uint8Array {
    if (bytes.byteLength < 8) return bytes

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const parts: Uint8Array[] = [bytes.subarray(0, 8)]
    let offset = 8
    let strippedAny = false

    while (offset + 12 <= bytes.byteLength) {
      const length = view.getUint32(offset, false)
      const chunkEnd = offset + 12 + length
      if (chunkEnd > bytes.byteLength) {
        return bytes
      }

      const type = ImagePayload.#readAscii(bytes, offset + 4, 4)
      if (PNG_METADATA_CHUNKS.has(type)) {
        strippedAny = true
      } else {
        parts.push(bytes.subarray(offset, chunkEnd))
      }

      offset = chunkEnd
      if (type === 'IEND') break
    }

    if (!strippedAny) return bytes
    return ImagePayload.#concat(parts)
  }

  // Losslessly strips WebP EXIF and XMP RIFF chunks and updates VP8X flags & RIFF size.
  static #stripWebpMetadata(bytes: Uint8Array): Uint8Array {
    if (bytes.byteLength < 12) return bytes

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const chunks: Uint8Array[] = []
    let offset = 12
    let strippedAny = false

    while (offset + 8 <= bytes.byteLength) {
      const fourcc = ImagePayload.#readAscii(bytes, offset, 4)
      const chunkSize = view.getUint32(offset + 4, true)
      const paddedSize = chunkSize + (chunkSize % 2)
      const chunkEnd = offset + 8 + paddedSize
      if (chunkEnd > bytes.byteLength) {
        return bytes
      }

      if (WEBP_METADATA_CHUNKS.has(fourcc)) {
        strippedAny = true
      } else if (fourcc === 'VP8X' && chunkSize >= 10) {
        const vp8xCopy = new Uint8Array(bytes.subarray(offset, chunkEnd))
        // Clear EXIF (bit 3 = 0x08) and XMP (bit 2 = 0x04) flags in VP8X header byte 8.
        vp8xCopy[8] = vp8xCopy[8] & ~(0x08 | 0x04)
        chunks.push(vp8xCopy)
      } else {
        chunks.push(bytes.subarray(offset, chunkEnd))
      }

      offset = chunkEnd
    }

    if (!strippedAny) return bytes

    const payloadLength = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
    const result = new Uint8Array(12 + payloadLength)
    result.set(bytes.subarray(0, 12), 0)
    new DataView(result.buffer).setUint32(4, 4 + payloadLength, true)

    let cursor = 12
    for (const chunk of chunks) {
      result.set(chunk, cursor)
      cursor += chunk.byteLength
    }

    return result
  }

  static #concat(parts: Uint8Array[]): Uint8Array {
    const total = parts.reduce((sum, part) => sum + part.byteLength, 0)
    const out = new Uint8Array(total)
    let cursor = 0
    for (const part of parts) {
      out.set(part, cursor)
      cursor += part.byteLength
    }
    return out
  }
}
