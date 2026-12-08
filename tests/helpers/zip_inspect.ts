import { readFileSync } from 'node:fs'
import { crc32 } from 'node:zlib'
import { decodePngPixels, pixelHexAt } from '#tests/helpers/png_decode'
import type { ZipArchiveEntry, ZipPngArchiveInfo, ZipPngEntryInfo } from '#tests/helpers/types'

export const SOCIAL_CAROUSEL_BACKDROP_HEX = {
  studio: '#100e0d',
  paper: '#ede7da',
  white: '#ffffff',
} as const

const PANEL_ASPECT_RATIO = 148.5 / 210
const SLIDE_PADDING_RATIO = 0.085
const SLIDE_PAGE_COUNTS = [1, 2, 2, 2, 1] as const

export function getCarouselSlidePageCenters(
  aspect: '4:5' | '1:1' | '9:16'
): ReadonlyArray<ReadonlyArray<{ x: number; y: number }>> {
  const width = 1080
  const height = aspect === '1:1' ? 1080 : aspect === '9:16' ? 1920 : 1350
  const availableWidth = width * (1 - SLIDE_PADDING_RATIO * 2)
  const availableHeight = height * (1 - SLIDE_PADDING_RATIO * 2)

  return SLIDE_PAGE_COUNTS.map((count) => {
    const footprintRatio = count * PANEL_ASPECT_RATIO
    const isHeightLimited = availableWidth / availableHeight > footprintRatio
    const pageHeight = isHeightLimited ? availableHeight : availableWidth / footprintRatio
    const pageWidth = pageHeight * PANEL_ASPECT_RATIO
    const startX = (width - pageWidth * count) / 2
    const centerY = Math.round(height / 2)

    return Array.from({ length: count }, (_, pageIndex) => ({
      x: Math.round(startX + (pageIndex + 0.5) * pageWidth),
      y: centerY,
    }))
  })
}

const LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50
const CENTRAL_DIRECTORY_HEADER_SIGNATURE = 0x02014b50
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50

const textDecoder = new TextDecoder('utf-8', { fatal: true })

function findEocdOffset(bytes: Uint8Array, view: DataView): number {
  const minOffset = Math.max(0, bytes.byteLength - 22 - 65535)
  const searchCount = bytes.byteLength - 22 - minOffset + 1

  const foundIndex = Array.from(
    { length: searchCount },
    (_, step) => bytes.byteLength - 22 - step
  ).find((offset) => view.getUint32(offset, true) === END_OF_CENTRAL_DIRECTORY_SIGNATURE)

  if (foundIndex === undefined) {
    throw new Error('ZIP End of Central Directory signature not found')
  }

  return foundIndex
}

function readCentralDirectoryEntries(
  bytes: Uint8Array,
  view: DataView,
  offset: number,
  remaining: number,
  acc: ZipArchiveEntry[]
): ZipArchiveEntry[] {
  if (remaining === 0) return acc

  const signature = view.getUint32(offset, true)
  if (signature !== CENTRAL_DIRECTORY_HEADER_SIGNATURE) {
    throw new Error(`Invalid central directory header signature at offset ${offset}`)
  }

  const flags = view.getUint16(offset + 8, true)
  const compressionMethod = view.getUint16(offset + 10, true)
  const dosTime = view.getUint16(offset + 12, true)
  const dosDate = view.getUint16(offset + 14, true)
  const expectedCrc = view.getUint32(offset + 16, true)
  const compressedSize = view.getUint32(offset + 20, true)
  const uncompressedSize = view.getUint32(offset + 24, true)
  const nameLength = view.getUint16(offset + 28, true)
  const extraLength = view.getUint16(offset + 30, true)
  const commentLength = view.getUint16(offset + 32, true)
  const localHeaderOffset = view.getUint32(offset + 42, true)

  const nameStart = offset + 46
  const name = textDecoder.decode(bytes.subarray(nameStart, nameStart + nameLength))
  const nextOffset = nameStart + nameLength + extraLength + commentLength

  const localSignature = view.getUint32(localHeaderOffset, true)
  if (localSignature !== LOCAL_FILE_HEADER_SIGNATURE) {
    throw new Error(`Invalid local file header signature for ${name}`)
  }

  const localFlags = view.getUint16(localHeaderOffset + 6, true)
  const localCompressionMethod = view.getUint16(localHeaderOffset + 8, true)
  const localDosTime = view.getUint16(localHeaderOffset + 10, true)
  const localDosDate = view.getUint16(localHeaderOffset + 12, true)
  const localCrc = view.getUint32(localHeaderOffset + 14, true)
  const localCompressedSize = view.getUint32(localHeaderOffset + 18, true)
  const localUncompressedSize = view.getUint32(localHeaderOffset + 22, true)
  const localNameLength = view.getUint16(localHeaderOffset + 26, true)
  const localExtraLength = view.getUint16(localHeaderOffset + 28, true)
  const localName = textDecoder.decode(
    bytes.subarray(localHeaderOffset + 30, localHeaderOffset + 30 + localNameLength)
  )

  if (
    localFlags !== flags ||
    localCompressionMethod !== compressionMethod ||
    localDosTime !== dosTime ||
    localDosDate !== dosDate ||
    localCrc !== expectedCrc ||
    localCompressedSize !== compressedSize ||
    localUncompressedSize !== uncompressedSize ||
    localName !== name
  ) {
    throw new Error(`Local file header mismatch for ${name}`)
  }

  const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength
  const data = bytes.slice(dataStart, dataStart + compressedSize)

  acc.push({
    name,
    flags,
    compressionMethod,
    crc32: expectedCrc,
    compressedSize,
    uncompressedSize,
    data,
  })

  return readCentralDirectoryEntries(bytes, view, nextOffset, remaining - 1, acc)
}

export function parseZipArchive(bytes: Uint8Array): ZipArchiveEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const eocdOffset = findEocdOffset(bytes, view)

  const totalEntries = view.getUint16(eocdOffset + 10, true)
  const centralDirSize = view.getUint32(eocdOffset + 12, true)
  const centralDirOffset = view.getUint32(eocdOffset + 16, true)

  if (centralDirOffset + centralDirSize > eocdOffset) {
    throw new Error('ZIP central directory bounds exceed archive length')
  }

  return readCentralDirectoryEntries(bytes, view, centralDirOffset, totalEntries, [])
}

function inspectPngEntry(entry: ZipArchiveEntry): ZipPngEntryInfo {
  const data = entry.data
  const { width, height, channels, pixels } = decodePngPixels(data)
  const crcValid = crc32(data) === entry.crc32

  return {
    name: entry.name,
    width,
    height,
    size: data.byteLength,
    crcValid,
    hasPngSignature: true,
    samplePixel: (x: number, y: number) => pixelHexAt(pixels, width, height, channels, x, y),
  }
}

export function inspectZipPngArchive(filePath: string): ZipPngArchiveInfo {
  const buffer = readFileSync(filePath)
  const rawEntries = parseZipArchive(
    new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  )
  const entries = rawEntries.map((entry) => inspectPngEntry(entry))

  return {
    entryCount: entries.length,
    entries,
  }
}
