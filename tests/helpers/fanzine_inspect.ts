import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { crc32, inflateRawSync } from 'node:zlib'
import { parseZipArchive } from '#tests/helpers/zip_inspect'
import type { InspectedFanzineArchive } from '#tests/helpers/types'

function extractEntryBytes(entry: { compressionMethod: number; data: Uint8Array }): Uint8Array {
  if (entry.compressionMethod === 0) {
    return entry.data
  }
  if (entry.compressionMethod === 8) {
    const inflated = inflateRawSync(entry.data)
    return new Uint8Array(inflated.buffer, inflated.byteOffset, inflated.byteLength)
  }
  throw new Error(`Unsupported compression method: ${entry.compressionMethod}`)
}

export function inspectFanzineArchive(filePath: string): InspectedFanzineArchive {
  const raw = readFileSync(filePath)
  const rawBytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
  const entries = parseZipArchive(rawBytes)

  const extracted = entries.map((entry) => {
    const data = extractEntryBytes(entry)
    return {
      name: entry.name,
      data,
      crcValid: crc32(data) === entry.crc32,
    }
  })

  const decoded = new Map(extracted.map((item) => [item.name, item.data]))
  const allCrcsValid = extracted.every((item) => item.crcValid)

  const manifestBytes = decoded.get('manifest.json')
  const zineBytes = decoded.get('zine.json')
  if (!manifestBytes || !zineBytes) {
    throw new Error('Archive missing manifest.json or zine.json')
  }

  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes))
  const document = JSON.parse(new TextDecoder().decode(zineBytes))

  const assetPaths = Array.from(decoded.keys())
    .filter((name) => name.startsWith('assets/'))
    .sort()
  const previewPath =
    Array.from(decoded.keys()).find((name) => name.startsWith('preview/cover.')) ?? null

  const assetEntries = Object.entries(document.assets as Record<string, { path: string }>)
  const allHashesValid = assetEntries.every(([assetId, meta]) => {
    const assetBytes = decoded.get(meta.path)
    if (!assetBytes) return false
    return createHash('sha256').update(assetBytes).digest('hex') === assetId
  })

  return {
    manifest,
    document,
    assetPaths,
    previewPath,
    allCrcsValid,
    allHashesValid,
  }
}

export function createMinimalFanzineArchiveBytes(options: {
  title: string
  coverText: string
  previewPngBytes?: Uint8Array
}): number[] {
  const nowIso = '2026-06-01T00:00:00.000Z'
  const previewPath = options.previewPngBytes ? 'preview/cover.png' : null
  const manifest = {
    containerVersion: 1,
    schemaVersion: 1,
    type: 'application/vnd.fanzines+zip',
    app: { name: 'fanzines.app' },
    entry: 'zine.json',
    preview: previewPath,
    title: options.title,
    format: 'mini-8',
    paperSize: 'a4',
    pageCount: 8,
    elementCount: 1,
    assetCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  }
  const pageIds = ['front-cover', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'back-cover']
  const document = {
    schemaVersion: 1,
    format: 'mini-8',
    paperSize: 'a4',
    pageUnits: { width: 1000, height: 1414.141414141414 },
    metadata: { title: options.title, createdAt: nowIso, updatedAt: nowIso },
    print: { guides: true, safeMargins: true },
    pages: pageIds.map((id) => ({
      id,
      style: { backgroundColor: '#ffffff', texture: 'none' },
      elements:
        id === 'front-cover'
          ? [
              {
                id: 'launched-text',
                type: 'text',
                x: 150,
                y: 226,
                width: 700,
                height: 180,
                rotation: 0,
                opacity: 1,
                text: options.coverText,
                fontFamily: 'Outfit',
                fontSize: 64,
                fontStyle: 'bold',
                fill: '#0b0a09',
                align: 'left',
                lineHeight: 1.2,
              },
            ]
          : [],
    })),
    assets: {},
  }

  const encoder = new TextEncoder()
  const files = [
    { name: 'manifest.json', data: encoder.encode(JSON.stringify(manifest)) },
    { name: 'zine.json', data: encoder.encode(JSON.stringify(document)) },
    ...(options.previewPngBytes
      ? [{ name: 'preview/cover.png', data: options.previewPngBytes }]
      : []),
  ]

  const prepared = files.reduce<
    Array<{
      nameBytes: Uint8Array
      data: Uint8Array
      crc: number
      localOffset: number
      cdOffsetDelta: number
    }>
  >((acc, file) => {
    const prev = acc[acc.length - 1]
    const localOffset = prev
      ? prev.localOffset + 30 + prev.nameBytes.byteLength + prev.data.byteLength
      : 0
    const cdOffsetDelta = prev ? prev.cdOffsetDelta + 46 + prev.nameBytes.byteLength : 0
    const nameBytes = encoder.encode(file.name)
    acc.push({
      nameBytes,
      data: file.data,
      crc: crc32(file.data),
      localOffset,
      cdOffsetDelta,
    })
    return acc
  }, [])

  const localSize = prepared.reduce(
    (sum, item) => sum + 30 + item.nameBytes.byteLength + item.data.byteLength,
    0
  )
  const cdSize = prepared.reduce((sum, item) => sum + 46 + item.nameBytes.byteLength, 0)

  const buffer = new ArrayBuffer(localSize + cdSize + 22)
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)

  for (const item of prepared) {
    const offset = item.localOffset
    view.setUint32(offset, 0x04034b50, true)
    view.setUint16(offset + 4, 20, true)
    view.setUint16(offset + 6, 0x0800, true)
    view.setUint16(offset + 8, 0, true)
    view.setUint32(offset + 14, item.crc, true)
    view.setUint32(offset + 18, item.data.byteLength, true)
    view.setUint32(offset + 22, item.data.byteLength, true)
    view.setUint16(offset + 26, item.nameBytes.byteLength, true)
    bytes.set(item.nameBytes, offset + 30)
    bytes.set(item.data, offset + 30 + item.nameBytes.byteLength)
  }

  for (const item of prepared) {
    const offset = localSize + item.cdOffsetDelta
    view.setUint32(offset, 0x02014b50, true)
    view.setUint16(offset + 4, 20, true)
    view.setUint16(offset + 6, 20, true)
    view.setUint16(offset + 8, 0x0800, true)
    view.setUint16(offset + 10, 0, true)
    view.setUint32(offset + 16, item.crc, true)
    view.setUint32(offset + 20, item.data.byteLength, true)
    view.setUint32(offset + 24, item.data.byteLength, true)
    view.setUint16(offset + 28, item.nameBytes.byteLength, true)
    view.setUint32(offset + 42, item.localOffset, true)
    bytes.set(item.nameBytes, offset + 46)
  }

  const eocdOffset = localSize + cdSize
  view.setUint32(eocdOffset, 0x06054b50, true)
  view.setUint16(eocdOffset + 8, prepared.length, true)
  view.setUint16(eocdOffset + 10, prepared.length, true)
  view.setUint32(eocdOffset + 12, cdSize, true)
  view.setUint32(eocdOffset + 16, localSize, true)

  return Array.from(bytes)
}
