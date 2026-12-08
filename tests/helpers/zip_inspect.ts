import { readFileSync } from 'node:fs'
import { crc32 } from 'node:zlib'
import type { ZipArchiveEntry, ZipPngArchiveInfo, ZipPngEntryInfo } from '#tests/helpers/types'

const LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50
const CENTRAL_DIRECTORY_HEADER_SIGNATURE = 0x02014b50
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const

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

  const localNameLength = view.getUint16(localHeaderOffset + 26, true)
  const localExtraLength = view.getUint16(localHeaderOffset + 28, true)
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
  const hasPngSignature =
    data.byteLength >= 24 && PNG_SIGNATURE.every((byte, index) => data[index] === byte)

  if (!hasPngSignature) {
    throw new Error(`Entry ${entry.name} does not have a valid PNG signature`)
  }

  const ihdrTag = String.fromCharCode(data[12], data[13], data[14], data[15])
  if (ihdrTag !== 'IHDR') {
    throw new Error(`Entry ${entry.name} is missing IHDR chunk (got ${ihdrTag})`)
  }

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const width = view.getUint32(16, false)
  const height = view.getUint32(20, false)
  const crcValid = crc32(data) === entry.crc32

  return {
    name: entry.name,
    width,
    height,
    size: data.byteLength,
    crcValid,
    hasPngSignature,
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
