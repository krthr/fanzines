export type PdfImagePlacement = {
  name: string
  xPt: number
  yPt: number
  widthPt: number
  heightPt: number
  centerHex: string
}

export type PdfPageInfo = {
  widthPt: number
  heightPt: number
  orientation: 'portrait' | 'landscape'
  images: PdfImagePlacement[]
}

export type PdfDocumentInfo = {
  pageCount: number
  pages: PdfPageInfo[]
}

export type PdfObject = {
  id: number
  dict: string
  stream: Buffer | null
}

export type DecodedPngImage = {
  width: number
  height: number
  channels: number
  pixels: Uint8Array
}

export type ZipArchiveEntry = {
  name: string
  flags: number
  compressionMethod: number
  crc32: number
  compressedSize: number
  uncompressedSize: number
  data: Uint8Array
}

export type ZipPngEntryInfo = {
  name: string
  width: number
  height: number
  size: number
  crcValid: boolean
  hasPngSignature: boolean
  samplePixel: (x: number, y: number) => string
}

export type ZipPngArchiveInfo = {
  entryCount: number
  entries: ZipPngEntryInfo[]
}

export type FakePostHogContext = {
  distinctId?: string
  sessionId?: string
  options?: { process_person_profile?: boolean }
}

export type CapturedPostHogEvent = {
  distinctId?: string
  event: string
  properties?: Record<string, unknown>
  options?: { process_person_profile?: boolean }
  context?: FakePostHogContext
}

export type CapturedPostHogException = {
  error: unknown
  distinctId?: string
  properties?: Record<string, unknown>
  context?: FakePostHogContext
}
