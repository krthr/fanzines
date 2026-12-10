import {
  FONT_OPTIONS,
  type FontOption,
  type TextElement,
  type ZineElement,
  type ZineElementDraft,
} from '../types/zine.js'

export const FONT_CATEGORIES = ['display', 'serif', 'mono', 'handwritten', 'sans'] as const

export type FontCategory = (typeof FONT_CATEGORIES)[number]

export type ZineFontMeta = {
  family: FontOption
  category: FontCategory
  isWebFont: boolean
  fallback: string
}

export type ZineFontGroup = {
  category: FontCategory
  fonts: readonly ZineFontMeta[]
}

// Default font for newly inserted text elements; loaded via EDITOR_FONTS_STYLESHEET_HREF
// when the editor or templates page mounts, with a clean sans-serif fallback until ready.
export const DEFAULT_TEXT_FONT: FontOption = 'Outfit'

export const FONT_LOAD_TIMEOUT_MS = 2500

export const HOME_PREVIEW_FONTS_STYLESHEET_HREF =
  'https://fonts.googleapis.com/css2?family=Anton&family=Instrument+Serif&display=swap'

export const EDITOR_FONTS_STYLESHEET_HREF =
  'https://fonts.googleapis.com/css2?family=Anton&family=Archivo:ital,wght@0,400;0,700;1,400&family=Archivo+Black&family=Bangers&family=Bricolage+Grotesque:wght@400;700&family=Caveat:wght@400;700&family=Coming+Soon&family=EB+Garamond:ital,wght@0,400;0,700;1,400&family=Henny+Penny&family=IBM+Plex+Mono:ital,wght@0,400;0,700;1,400&family=Instrument+Sans:ital,wght@0,400;0,700;1,400&family=Instrument+Serif:ital@0;1&family=Mountains+of+Christmas:wght@400;700&family=Newsreader:ital,wght@0,400;0,700;1,400&family=Outfit:wght@400;700&family=Permanent+Marker&family=Playfair+Display:ital,wght@0,400;0,700;1,400&family=Space+Grotesk:wght@400;700&family=Special+Elite&family=Syne:wght@400;700&family=Syne+Mono&family=Work+Sans:ital,wght@0,400;0,700;1,400&display=swap'

export function ensureFontStylesheet(href: string, key: string): void {
  if (typeof document === 'undefined' || !document.head) {
    return
  }

  if (document.head.querySelector(`link[data-zine-fonts="${key}"]`)) {
    return
  }

  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  link.dataset.zineFonts = key
  link.addEventListener('error', () => link.remove(), { once: true })

  // Insert before local stylesheets so self-hosted @font-face rules win for Latin UI text
  // without re-downloading them from Google Fonts.
  const firstSheet = document.head.querySelector('link[rel="stylesheet"], style')
  document.head.insertBefore(link, firstSheet)
}

export const ZINE_FONTS: Record<FontOption, ZineFontMeta> = {
  'Anton': {
    family: 'Anton',
    category: 'display',
    isWebFont: true,
    fallback: "Impact, 'Arial Narrow Bold', sans-serif",
  },
  'Archivo Black': {
    family: 'Archivo Black',
    category: 'display',
    isWebFont: true,
    fallback: "'Arial Black', Impact, sans-serif",
  },
  'Syne': {
    family: 'Syne',
    category: 'display',
    isWebFont: true,
    fallback: 'Arial, sans-serif',
  },
  'Bangers': {
    family: 'Bangers',
    category: 'display',
    isWebFont: true,
    fallback: 'Impact, fantasy',
  },
  'Henny Penny': {
    family: 'Henny Penny',
    category: 'display',
    isWebFont: true,
    fallback: 'fantasy, cursive',
  },
  'Impact': {
    family: 'Impact',
    category: 'display',
    isWebFont: false,
    fallback: "'Arial Narrow Bold', sans-serif",
  },
  'Playfair Display': {
    family: 'Playfair Display',
    category: 'serif',
    isWebFont: true,
    fallback: 'Georgia, serif',
  },
  'EB Garamond': {
    family: 'EB Garamond',
    category: 'serif',
    isWebFont: true,
    fallback: 'Georgia, serif',
  },
  'Newsreader': {
    family: 'Newsreader',
    category: 'serif',
    isWebFont: true,
    fallback: 'Georgia, serif',
  },
  'Instrument Serif': {
    family: 'Instrument Serif',
    category: 'serif',
    isWebFont: true,
    fallback: 'Georgia, serif',
  },
  'Georgia': {
    family: 'Georgia',
    category: 'serif',
    isWebFont: false,
    fallback: 'serif',
  },
  'Special Elite': {
    family: 'Special Elite',
    category: 'mono',
    isWebFont: true,
    fallback: "'Courier New', monospace",
  },
  'IBM Plex Mono': {
    family: 'IBM Plex Mono',
    category: 'mono',
    isWebFont: true,
    fallback: "'Courier New', monospace",
  },
  'Syne Mono': {
    family: 'Syne Mono',
    category: 'mono',
    isWebFont: true,
    fallback: "'Courier New', monospace",
  },
  'Courier New': {
    family: 'Courier New',
    category: 'mono',
    isWebFont: false,
    fallback: 'monospace',
  },
  'Coming Soon': {
    family: 'Coming Soon',
    category: 'handwritten',
    isWebFont: true,
    fallback: 'cursive',
  },
  'Caveat': {
    family: 'Caveat',
    category: 'handwritten',
    isWebFont: true,
    fallback: 'cursive',
  },
  'Permanent Marker': {
    family: 'Permanent Marker',
    category: 'handwritten',
    isWebFont: true,
    fallback: 'cursive',
  },
  'Mountains of Christmas': {
    family: 'Mountains of Christmas',
    category: 'handwritten',
    isWebFont: true,
    fallback: 'cursive',
  },
  'Outfit': {
    family: 'Outfit',
    category: 'sans',
    isWebFont: true,
    fallback: 'Arial, sans-serif',
  },
  'Space Grotesk': {
    family: 'Space Grotesk',
    category: 'sans',
    isWebFont: true,
    fallback: 'Arial, sans-serif',
  },
  'Bricolage Grotesque': {
    family: 'Bricolage Grotesque',
    category: 'sans',
    isWebFont: true,
    fallback: 'Arial, sans-serif',
  },
  'Instrument Sans': {
    family: 'Instrument Sans',
    category: 'sans',
    isWebFont: true,
    fallback: 'Arial, sans-serif',
  },
  'Work Sans': {
    family: 'Work Sans',
    category: 'sans',
    isWebFont: true,
    fallback: 'Arial, sans-serif',
  },
  'Archivo': {
    family: 'Archivo',
    category: 'sans',
    isWebFont: true,
    fallback: 'Arial, sans-serif',
  },
  'Arial': {
    family: 'Arial',
    category: 'sans',
    isWebFont: false,
    fallback: 'Helvetica, sans-serif',
  },
}

export const ZINE_FONT_GROUPS: readonly ZineFontGroup[] = FONT_CATEGORIES.map((category) => ({
  category,
  fonts: FONT_OPTIONS.map((family) => ZINE_FONTS[family]).filter(
    (meta) => meta.category === category
  ),
}))

export function isWebFont(fontFamily: string): boolean {
  return ZINE_FONTS[fontFamily as FontOption]?.isWebFont ?? false
}

export function getFontCssStack(fontFamily: FontOption): string {
  const meta = ZINE_FONTS[fontFamily]
  if (!meta) return `"${fontFamily}", sans-serif`

  return `"${meta.family}", ${meta.fallback}`
}

type TextFontStyle = TextElement['fontStyle']

type FontFaceLoader = {
  load: (font: string, text?: string) => Promise<ReadonlyArray<unknown>>
  check?: (font: string, text?: string) => boolean
}

export type EnsureFontOptions = {
  text?: string
  timeoutMs?: number
  fontSet?: FontFaceLoader | null
  waitForStylesheets?: (timeoutMs: number) => Promise<boolean>
}

type CachedFontLoad = {
  promise: Promise<void>
  settled: boolean
}

// Deduplicates concurrent and completed loads per face + non-ASCII character subset;
// timeouts, rejections, empty matches, and stale faces removed on navigation are evicted.
const fontLoadCache = new Map<string, CachedFontLoad>()

export function resetFontLoadCache() {
  fontLoadCache.clear()
}

export function formatFontLoadDescriptor(
  fontFamily: string,
  fontStyle: TextFontStyle = 'normal'
): string {
  if (fontStyle === 'bold') return `700 16px "${fontFamily}"`
  if (fontStyle === 'italic') return `italic 400 16px "${fontFamily}"`
  return `400 16px "${fontFamily}"`
}

// Sorted unique non-ASCII characters in `text`: Google Fonts splits extended Latin,
// Vietnamese, Cyrillic, etc. into separate unicode-range files.
export function getNonAsciiSignature(text = ''): string {
  const chars = new Set<string>()

  for (const char of text) {
    if ((char.codePointAt(0) ?? 0) > 127) {
      chars.add(char)
    }
  }

  return Array.from(chars).sort().join('')
}

function normalizeFontSample(text?: string): { signature: string; sample: string } {
  const signature = getNonAsciiSignature(text)
  return {
    signature,
    sample: signature ? ` ${signature}` : ' ',
  }
}

function resolveFontSet(options?: EnsureFontOptions): FontFaceLoader | null {
  if (options && 'fontSet' in options) {
    return options.fontSet ?? null
  }

  if (typeof document === 'undefined' || !document.fonts) {
    return null
  }

  if (typeof document.fonts.load !== 'function') {
    return null
  }

  return document.fonts
}

// Editor and template font stylesheets are appended asynchronously on client mount.
// Waiting for pending stylesheets ensures `document.fonts.load` sees their `@font-face` rules.
function waitForPendingStylesheets(timeoutMs: number): Promise<boolean> {
  if (typeof document === 'undefined' || !document.head || timeoutMs <= 0) {
    return Promise.resolve(false)
  }

  const pending = Array.from(
    document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')
  ).filter((link) => !link.sheet)

  if (pending.length === 0) {
    return Promise.resolve(false)
  }

  return new Promise<boolean>((resolve) => {
    let remaining = pending.length
    let settled = false

    const finish = (didWait: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      for (const link of pending) {
        link.removeEventListener('load', onDone)
        link.removeEventListener('error', onDone)
      }
      resolve(didWait)
    }

    const onDone = () => {
      remaining -= 1
      if (remaining <= 0) finish(true)
    }

    const timer = setTimeout(() => finish(true), timeoutMs)

    for (const link of pending) {
      link.addEventListener('load', onDone, { once: true })
      link.addEventListener('error', onDone, { once: true })
    }
  })
}

function loadFontFaceWithTimeout(
  fontSet: FontFaceLoader,
  descriptor: string,
  sample: string,
  timeoutMs: number
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false

    const finish = (loaded: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(loaded)
    }

    const timer = setTimeout(() => finish(false), Math.max(0, timeoutMs))

    let loadResult: Promise<ReadonlyArray<unknown>>
    try {
      loadResult = Promise.resolve(
        sample === ' ' ? fontSet.load(descriptor) : fontSet.load(descriptor, sample)
      )
    } catch {
      finish(false)
      return
    }

    loadResult.then(
      (faces) => finish(Array.isArray(faces) ? faces.length > 0 : true),
      () => finish(false)
    )
  })
}

function isFontFaceLoaded(fontSet: FontFaceLoader, descriptor: string, sample: string): boolean {
  if (typeof fontSet.check !== 'function') return true

  try {
    return sample === ' ' ? fontSet.check(descriptor) : fontSet.check(descriptor, sample)
  } catch {
    return true
  }
}

export async function ensureFontLoaded(
  fontFamily: string,
  fontStyle: TextFontStyle = 'normal',
  options?: EnsureFontOptions
): Promise<void> {
  if (!isWebFont(fontFamily)) return

  const fontSet = resolveFontSet(options)
  if (!fontSet) return

  const descriptor = formatFontLoadDescriptor(fontFamily, fontStyle)
  const { signature, sample } = normalizeFontSample(options?.text)
  const cacheKey = `${descriptor}|${signature}`

  const existing = fontLoadCache.get(cacheKey)
  if (existing) {
    if (!existing.settled || isFontFaceLoaded(fontSet, descriptor, sample)) {
      await existing.promise
      return
    }
    fontLoadCache.delete(cacheKey)
  }

  const timeoutMs = options?.timeoutMs ?? FONT_LOAD_TIMEOUT_MS
  const waitForSheets = options?.waitForStylesheets ?? waitForPendingStylesheets

  const entry: CachedFontLoad = {
    settled: false,
    promise: Promise.resolve(),
  }

  entry.promise = (async () => {
    const startedAt = Date.now()
    let loaded = await loadFontFaceWithTimeout(fontSet, descriptor, sample, timeoutMs)

    if (!loaded) {
      const remainingMs = timeoutMs - (Date.now() - startedAt)
      if (remainingMs > 0 && (await waitForSheets(remainingMs))) {
        const retryTimeoutMs = Math.max(0, timeoutMs - (Date.now() - startedAt))
        if (retryTimeoutMs > 0) {
          loaded = await loadFontFaceWithTimeout(fontSet, descriptor, sample, retryTimeoutMs)
        }
      }
    }

    entry.settled = true
    if (!loaded && fontLoadCache.get(cacheKey) === entry) {
      fontLoadCache.delete(cacheKey)
    }
  })()

  fontLoadCache.set(cacheKey, entry)
  await entry.promise
}

export async function ensureZineFontsLoaded(
  elements: ReadonlyArray<ZineElement | ZineElementDraft>,
  options?: EnsureFontOptions
): Promise<void> {
  const faces = new Map<
    string,
    { fontFamily: FontOption; fontStyle: TextFontStyle; text: string }
  >()

  for (const element of elements) {
    if (element.type !== 'text') continue
    if (!isWebFont(element.fontFamily)) continue

    const descriptor = formatFontLoadDescriptor(element.fontFamily, element.fontStyle)
    const existing = faces.get(descriptor)

    if (existing) {
      existing.text += element.text
      continue
    }

    faces.set(descriptor, {
      fontFamily: element.fontFamily,
      fontStyle: element.fontStyle,
      text: element.text,
    })
  }

  if (faces.size === 0) return

  await Promise.all(
    Array.from(faces.values(), ({ fontFamily, fontStyle, text }) =>
      ensureFontLoaded(fontFamily, fontStyle, { ...options, text })
    )
  )
}
