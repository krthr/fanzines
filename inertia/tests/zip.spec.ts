import { test } from '@japa/runner'
import { crc32, createZipArchive } from '../utils/zip.js'
import { parseStoredZip } from './helpers.js'

test.group('zip', () => {
  test('computes IEEE 802.3 CRC32 for standard test vectors', ({ assert }) => {
    const encoder = new TextEncoder()

    assert.equal(crc32(new Uint8Array(0)), 0x00000000)
    assert.equal(crc32(encoder.encode('123456789')), 0xcbf43926)
  })

  test('creates a valid empty Store-mode ZIP archive', ({ assert }) => {
    const archive = createZipArchive([])
    const entries = parseStoredZip(archive)

    assert.equal(archive.byteLength, 22)
    assert.deepEqual(entries, [])
  })

  test('packs multiple binary entries with exact bytes, CRC32, UTF-8 names, and DOS timestamps', ({
    assert,
  }) => {
    const firstPayload = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff,
    ])
    const secondPayload = new TextEncoder().encode('Fanzine carousel slide — edición ñ')
    const thirdPayload = new Uint8Array(0)
    const modifiedAt = new Date(2026, 11, 8, 14, 30, 12)

    const archive = createZipArchive(
      [
        { name: '01-cover.png', data: firstPayload },
        { name: '02-doble-páginas.txt', data: secondPayload },
        { name: 'empty.bin', data: thirdPayload },
      ],
      modifiedAt
    )
    const entries = parseStoredZip(archive)

    assert.lengthOf(entries, 3)

    assert.equal(entries[0].name, '01-cover.png')
    assert.equal(entries[0].compressionMethod, 0)
    assert.equal(entries[0].flags, 0x0800)
    assert.equal(entries[0].crc32, crc32(firstPayload))
    assert.equal(entries[0].compressedSize, firstPayload.byteLength)
    assert.equal(entries[0].uncompressedSize, firstPayload.byteLength)
    assert.deepEqual(Array.from(entries[0].data), Array.from(firstPayload))

    assert.equal(entries[1].name, '02-doble-páginas.txt')
    assert.equal(entries[1].flags, 0x0800)
    assert.equal(entries[1].crc32, crc32(secondPayload))
    assert.deepEqual(Array.from(entries[1].data), Array.from(secondPayload))

    assert.equal(entries[2].name, 'empty.bin')
    assert.equal(entries[2].crc32, 0)
    assert.equal(entries[2].compressedSize, 0)
    assert.equal(entries[2].data.byteLength, 0)

    const expectedDosTime = (14 << 11) | (30 << 5) | 6
    const expectedDosDate = ((2026 - 1980) << 9) | (12 << 5) | 8
    assert.equal(entries[0].dosTime, expectedDosTime)
    assert.equal(entries[0].dosDate, expectedDosDate)
  })
})
