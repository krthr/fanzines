import { readdirSync, readFileSync } from 'node:fs'
import type {} from '@japa/assert'

export type LocaleLayouts = {
  categories: Record<string, string>
  names: Record<string, string>
  copy: Record<string, Record<string, string>>
}

export function listLocaleCodes(): string[] {
  return readdirSync(new URL('../../resources/lang', import.meta.url), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
}

export function loadLocaleLayouts() {
  return listLocaleCodes().map((code) => {
    const editor = JSON.parse(
      readFileSync(new URL(`../../resources/lang/${code}/editor.json`, import.meta.url), 'utf-8')
    ) as { layouts: LocaleLayouts }

    return { localeName: code, localeLayouts: editor.layouts }
  })
}

export function loadLocaleFontCategories() {
  return listLocaleCodes().map((code) => {
    const editor = JSON.parse(
      readFileSync(new URL(`../../resources/lang/${code}/editor.json`, import.meta.url), 'utf-8')
    ) as { inspector: { fontCategories?: Record<string, string> } }

    return { localeName: code, fontCategories: editor.inspector.fontCategories ?? {} }
  })
}

export type LocalePageBackground = {
  textures: Record<string, string>
  colors: Record<string, string>
}

export type LocaleImageFilters = {
  filters: Record<string, string>
  risographColors: Record<string, string>
}

export function loadLocaleImageFilters() {
  return listLocaleCodes().map((code) => {
    const editor = JSON.parse(
      readFileSync(new URL(`../../resources/lang/${code}/editor.json`, import.meta.url), 'utf-8')
    ) as { inspector?: Partial<LocaleImageFilters> }

    return {
      localeName: code,
      imageFilters: {
        filters: editor.inspector?.filters ?? {},
        risographColors: editor.inspector?.risographColors ?? {},
      },
    }
  })
}

export type LocaleStarters = {
  items: Record<string, { name?: string; tagline?: string }>
}

export type LocaleTemplatesPage = {
  items: Record<string, { description?: string; bestFor?: string }>
  printable?: { pdfFilename?: string; pdfPanelHint?: string }
}

export function loadLocaleStarters() {
  return listLocaleCodes().map((code) => {
    const editor = JSON.parse(
      readFileSync(new URL(`../../resources/lang/${code}/editor.json`, import.meta.url), 'utf-8')
    ) as { starters?: Partial<LocaleStarters> }

    return {
      localeName: code,
      starters: {
        items: editor.starters?.items ?? {},
      },
    }
  })
}

export function loadLocaleTemplatesPage() {
  return listLocaleCodes().map((code) => {
    const templates = JSON.parse(
      readFileSync(new URL(`../../resources/lang/${code}/templates.json`, import.meta.url), 'utf-8')
    ) as Partial<LocaleTemplatesPage>

    return {
      localeName: code,
      templatesPage: {
        items: templates.items ?? {},
        printable: templates.printable,
      },
    }
  })
}

export function loadLocalePageBackground() {
  return listLocaleCodes().map((code) => {
    const editor = JSON.parse(
      readFileSync(new URL(`../../resources/lang/${code}/editor.json`, import.meta.url), 'utf-8')
    ) as { page?: Partial<LocalePageBackground> }

    return {
      localeName: code,
      pageBackground: {
        textures: editor.page?.textures ?? {},
        colors: editor.page?.colors ?? {},
      },
    }
  })
}

export function interpolateSampleCopy(message: string) {
  return message.replaceAll('{year}', '2026').replaceAll('{month}', 'NOV 2026')
}

export function loadFlattenedLocale(locale: string): Record<string, string> {
  const sections = [
    'admin',
    'app',
    'auth',
    'editor',
    'editorPage',
    'error',
    'guide',
    'home',
    'legal',
    'pages',
    'reader',
    'templates',
    'zines',
  ] as const
  const result: Record<string, string> = {}

  const flatten = (obj: Record<string, unknown>, prefix: string) => {
    for (const [key, value] of Object.entries(obj)) {
      const nextKey = `${prefix}.${key}`
      if (typeof value === 'string') {
        result[nextKey] = value
      } else if (value && typeof value === 'object') {
        flatten(value as Record<string, unknown>, nextKey)
      }
    }
  }

  for (const section of sections) {
    const raw = JSON.parse(
      readFileSync(
        new URL(`../../resources/lang/${locale}/${section}.json`, import.meta.url),
        'utf-8'
      )
    ) as Record<string, unknown>
    flatten(raw, section)
  }

  return result
}

export type ParsedZipEntry = {
  name: string
  flags: number
  compressionMethod: number
  dosTime: number
  dosDate: number
  crc32: number
  compressedSize: number
  uncompressedSize: number
  data: Uint8Array
}

export function parseStoredZip(bytes: Uint8Array): ParsedZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const decoder = new TextDecoder('utf-8', { fatal: true })

  let eocdOffset = -1
  for (let offset = bytes.byteLength - 22; offset >= 0; offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      eocdOffset = offset
      break
    }
  }

  if (eocdOffset === -1) {
    throw new Error('Missing ZIP End of Central Directory record')
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true)
  let cdOffset = view.getUint32(eocdOffset + 16, true)
  const entries: ParsedZipEntry[] = []

  for (let i = 0; i < totalEntries; i++) {
    if (view.getUint32(cdOffset, true) !== 0x02014b50) {
      throw new Error(`Invalid Central Directory signature at ${cdOffset}`)
    }

    const flags = view.getUint16(cdOffset + 8, true)
    const compressionMethod = view.getUint16(cdOffset + 10, true)
    const dosTime = view.getUint16(cdOffset + 12, true)
    const dosDate = view.getUint16(cdOffset + 14, true)
    const entryCrc = view.getUint32(cdOffset + 16, true)
    const compressedSize = view.getUint32(cdOffset + 20, true)
    const uncompressedSize = view.getUint32(cdOffset + 24, true)
    const nameLength = view.getUint16(cdOffset + 28, true)
    const extraLength = view.getUint16(cdOffset + 30, true)
    const commentLength = view.getUint16(cdOffset + 32, true)
    const localOffset = view.getUint32(cdOffset + 42, true)

    const name = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLength))
    cdOffset += 46 + nameLength + extraLength + commentLength

    if (view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error(`Invalid Local File Header signature for ${name}`)
    }

    const localFlags = view.getUint16(localOffset + 6, true)
    const localCompressionMethod = view.getUint16(localOffset + 8, true)
    const localDosTime = view.getUint16(localOffset + 10, true)
    const localDosDate = view.getUint16(localOffset + 12, true)
    const localCrc = view.getUint32(localOffset + 14, true)
    const localCompressedSize = view.getUint32(localOffset + 18, true)
    const localUncompressedSize = view.getUint32(localOffset + 22, true)
    const localNameLength = view.getUint16(localOffset + 26, true)
    const localExtraLength = view.getUint16(localOffset + 28, true)
    const localName = decoder.decode(
      bytes.subarray(localOffset + 30, localOffset + 30 + localNameLength)
    )

    if (localFlags !== flags) {
      throw new Error(`Local File Header flags mismatch for ${name}`)
    }
    if (localCompressionMethod !== compressionMethod) {
      throw new Error(`Local File Header compression method mismatch for ${name}`)
    }
    if (localDosTime !== dosTime) {
      throw new Error(`Local File Header DOS time mismatch for ${name}`)
    }
    if (localDosDate !== dosDate) {
      throw new Error(`Local File Header DOS date mismatch for ${name}`)
    }
    if (localCrc !== entryCrc) {
      throw new Error(`Local File Header CRC32 mismatch for ${name}`)
    }
    if (localCompressedSize !== compressedSize) {
      throw new Error(`Local File Header compressed size mismatch for ${name}`)
    }
    if (localUncompressedSize !== uncompressedSize) {
      throw new Error(`Local File Header uncompressed size mismatch for ${name}`)
    }
    if (localName !== name) {
      throw new Error(`Local File Header filename mismatch for ${name}`)
    }

    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const data = bytes.slice(dataStart, dataStart + compressedSize)

    entries.push({
      name,
      flags,
      compressionMethod,
      dosTime,
      dosDate,
      crc32: entryCrc,
      compressedSize,
      uncompressedSize,
      data,
    })
  }

  return entries
}
