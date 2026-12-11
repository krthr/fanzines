import { test } from '@japa/runner'
import FanzineDocument from '#fanzine/fanzine_document'
import ImagePayload from '#fanzine/image_payload'
import {
  TINY_PNG_BYTES,
  createJpegWithExifBytes,
  createSampleZineDocument,
} from '#tests/helpers/zine_fixtures'

test.group('FanzineDocument', () => {
  test('parses a valid document and extracts asset references and counts', ({ assert }) => {
    const sha = 'a'.repeat(64)
    const raw = createSampleZineDocument({ title: '  My Issue #1  ', assetSha256: sha })

    const doc = FanzineDocument.parse(raw)

    assert.equal(doc.title(), 'My Issue #1')
    assert.equal(doc.elementCount(), 2)
    assert.equal(doc.filledPageCount(), 1)
    assert.deepEqual(doc.referencedAssetIds(), [sha])
  })

  test('rejects external http image URLs in document elements', ({ assert }) => {
    const raw = createSampleZineDocument()
    raw.pages[0].elements.push({
      id: 'bad-img',
      type: 'image',
      src: 'https://evil.example/tracker.png',
      naturalWidth: 100,
      naturalHeight: 100,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      rotation: 0,
      opacity: 1,
    })

    assert.throws(() => FanzineDocument.parse(raw), /asset:\/\/<sha256>/)
  })

  test('rejects documents with unsupported schema versions', ({ assert }) => {
    const raw = { ...createSampleZineDocument(), schemaVersion: 2 }

    assert.throws(() => FanzineDocument.parse(raw), /Unsupported zine schemaVersion/)
  })
})

test.group('ImagePayload', () => {
  test('sniffs PNG magic bytes, reads dimensions, and computes SHA-256', ({ assert }) => {
    const payload = ImagePayload.fromBytes(new Uint8Array(TINY_PNG_BYTES))

    assert.equal(payload.mimeType(), 'image/png')
    assert.equal(payload.extension(), 'png')
    assert.deepEqual(payload.dimensions(), { width: 1, height: 1 })
    assert.match(payload.sha256(), /^[0-9a-f]{64}$/)
  })

  test('rejects SVG markup disguised as an image', ({ assert }) => {
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    )

    assert.throws(() => ImagePayload.fromBytes(svg), /Unsupported or invalid raster image/)
  })

  test('rejects PNG decompression bombs exceeding safe dimensions', ({ assert }) => {
    const bomb = new Uint8Array(TINY_PNG_BYTES)
    const view = new DataView(bomb.buffer, bomb.byteOffset, bomb.byteLength)
    view.setUint32(16, 12000, false) // width = 12000px > 8192px

    assert.throws(() => ImagePayload.fromBytes(bomb), /Image dimensions exceed safe limits/)
  })

  test('losslessly strips EXIF GPS metadata from JPEG uploads', ({ assert }) => {
    const rawJpeg = createJpegWithExifBytes()
    assert.include(Buffer.from(rawJpeg).toString('ascii'), 'FAKE_GPS_COORDINATES_42')

    const stripped = ImagePayload.fromBytes(rawJpeg).stripMetadata()

    assert.equal(stripped.mimeType(), 'image/jpeg')
    assert.deepEqual(stripped.dimensions(), { width: 1, height: 1 })
    assert.notInclude(Buffer.from(stripped.bytes()).toString('ascii'), 'FAKE_GPS_COORDINATES_42')
  })

  test('verifies AVIF ispe dimensions and rejects oversized or unreadable images', ({ assert }) => {
    const buildBox = (type: string, body: Buffer) => {
      const header = Buffer.alloc(8)
      header.writeUInt32BE(8 + body.length, 0)
      header.write(type, 4, 4, 'ascii')
      return Buffer.concat([header, body])
    }

    const buildAvif = (dims?: { width: number; height: number }) => {
      const ftyp = buildBox('ftyp', Buffer.from('avif\0\0\0\0avifmif1', 'ascii'))
      if (!dims) {
        return new Uint8Array(ftyp)
      }
      const ispeBody = Buffer.alloc(12)
      ispeBody.writeUInt32BE(dims.width, 4)
      ispeBody.writeUInt32BE(dims.height, 8)
      const ipco = buildBox('ipco', buildBox('ispe', ispeBody))
      const iprp = buildBox('iprp', ipco)
      const meta = buildBox('meta', Buffer.concat([Buffer.alloc(4), iprp]))
      return new Uint8Array(Buffer.concat([ftyp, meta]))
    }

    const valid = ImagePayload.fromBytes(buildAvif({ width: 64, height: 32 }))
    assert.equal(valid.mimeType(), 'image/avif')
    assert.deepEqual(valid.dimensions(), { width: 64, height: 32 })

    assert.throws(
      () => ImagePayload.fromBytes(buildAvif({ width: 12000, height: 12000 })),
      /Image dimensions exceed safe limits/
    )

    assert.throws(() => ImagePayload.fromBytes(buildAvif()), /Could not verify image dimensions/)

    const truncatedJpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
    ])
    assert.throws(() => ImagePayload.fromBytes(truncatedJpeg), /Could not verify image dimensions/)
  })
})
