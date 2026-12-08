export type ZipEntry = {
  name: string
  data: Uint8Array
}

const LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50
const CENTRAL_DIRECTORY_HEADER_SIGNATURE = 0x02014b50
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50

const ZIP_VERSION = 20
const UTF8_FILENAME_FLAG = 0x0800
const STORE_COMPRESSION_METHOD = 0

const LOCAL_HEADER_FIXED_SIZE = 30
const CENTRAL_HEADER_FIXED_SIZE = 46
const EOCD_SIZE = 22

const textEncoder = new TextEncoder()

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)

  for (let i = 0; i < 256; i++) {
    let value = i
    for (let bit = 0; bit < 8; bit++) {
      value = (value & 1) !== 0 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[i] = value >>> 0
  }

  return table
})()

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff

  for (const byte of data) {
    crc = CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }

  return (crc ^ 0xffffffff) >>> 0
}

function encodeDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107)
  const month = date.getMonth() + 1
  const day = date.getDate()
  const hours = date.getHours()
  const minutes = date.getMinutes()
  const seconds = Math.floor(date.getSeconds() / 2)

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f)
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f)

  return { dosTime, dosDate }
}

type PreparedZipEntry = {
  nameBytes: Uint8Array
  data: Uint8Array
  crc: number
  localOffset: number
}

// Builds a standard Store-mode ZIP archive (method 0) with UTF-8 filenames.
// PNG files are already deflate-compressed, so Store mode keeps the archive
// valid across macOS, Windows, iOS, and Android with zero dependencies.
export function createZipArchive(
  entries: readonly ZipEntry[],
  modifiedAt: Date = new Date()
): Uint8Array<ArrayBuffer> {
  const { dosTime, dosDate } = encodeDosDateTime(modifiedAt)
  const prepared: PreparedZipEntry[] = []

  let localSectionSize = 0
  let centralDirectorySize = 0

  for (const entry of entries) {
    const nameBytes = textEncoder.encode(entry.name)
    prepared.push({
      nameBytes,
      data: entry.data,
      crc: crc32(entry.data),
      localOffset: localSectionSize,
    })

    localSectionSize += LOCAL_HEADER_FIXED_SIZE + nameBytes.byteLength + entry.data.byteLength
    centralDirectorySize += CENTRAL_HEADER_FIXED_SIZE + nameBytes.byteLength
  }

  const totalSize = localSectionSize + centralDirectorySize + EOCD_SIZE
  const buffer = new ArrayBuffer(totalSize)
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)

  let offset = 0

  for (const entry of prepared) {
    view.setUint32(offset, LOCAL_FILE_HEADER_SIGNATURE, true)
    view.setUint16(offset + 4, ZIP_VERSION, true)
    view.setUint16(offset + 6, UTF8_FILENAME_FLAG, true)
    view.setUint16(offset + 8, STORE_COMPRESSION_METHOD, true)
    view.setUint16(offset + 10, dosTime, true)
    view.setUint16(offset + 12, dosDate, true)
    view.setUint32(offset + 14, entry.crc, true)
    view.setUint32(offset + 18, entry.data.byteLength, true)
    view.setUint32(offset + 22, entry.data.byteLength, true)
    view.setUint16(offset + 26, entry.nameBytes.byteLength, true)
    view.setUint16(offset + 28, 0, true)
    offset += LOCAL_HEADER_FIXED_SIZE

    bytes.set(entry.nameBytes, offset)
    offset += entry.nameBytes.byteLength

    bytes.set(entry.data, offset)
    offset += entry.data.byteLength
  }

  const centralDirectoryOffset = offset

  for (const entry of prepared) {
    view.setUint32(offset, CENTRAL_DIRECTORY_HEADER_SIGNATURE, true)
    view.setUint16(offset + 4, ZIP_VERSION, true)
    view.setUint16(offset + 6, ZIP_VERSION, true)
    view.setUint16(offset + 8, UTF8_FILENAME_FLAG, true)
    view.setUint16(offset + 10, STORE_COMPRESSION_METHOD, true)
    view.setUint16(offset + 12, dosTime, true)
    view.setUint16(offset + 14, dosDate, true)
    view.setUint32(offset + 16, entry.crc, true)
    view.setUint32(offset + 20, entry.data.byteLength, true)
    view.setUint32(offset + 24, entry.data.byteLength, true)
    view.setUint16(offset + 28, entry.nameBytes.byteLength, true)
    view.setUint16(offset + 30, 0, true)
    view.setUint16(offset + 32, 0, true)
    view.setUint16(offset + 34, 0, true)
    view.setUint16(offset + 36, 0, true)
    view.setUint32(offset + 38, 0, true)
    view.setUint32(offset + 42, entry.localOffset, true)
    offset += CENTRAL_HEADER_FIXED_SIZE

    bytes.set(entry.nameBytes, offset)
    offset += entry.nameBytes.byteLength
  }

  view.setUint32(offset, END_OF_CENTRAL_DIRECTORY_SIGNATURE, true)
  view.setUint16(offset + 4, 0, true)
  view.setUint16(offset + 6, 0, true)
  view.setUint16(offset + 8, prepared.length, true)
  view.setUint16(offset + 10, prepared.length, true)
  view.setUint32(offset + 12, centralDirectorySize, true)
  view.setUint32(offset + 16, centralDirectoryOffset, true)
  view.setUint16(offset + 20, 0, true)

  return bytes
}
