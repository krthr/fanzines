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

// Outfit is loaded globally in inertia_layout.edge, so newly inserted text renders crisply
// immediately without waiting on an editor-only font download.
export const DEFAULT_TEXT_FONT: FontOption = 'Outfit'

export const FONT_LOAD_TIMEOUT_MS = 2500

export const ZINE_FONTS: Record<FontOption, ZineFontMeta> = {
  'Anton': {
    family: 'Anton',
    category: 'display',
    isWebFont: true,
    fallback: "Impact, 'Arial Narrow Bold', sans-serif",
  },
  'Bangers': {
    family: 'Bangers',
    category: 'display',
    isWebFont: true,
    fallback: 'Impact, fantasy',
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
}

export type EnsureFontOptions = {
  timeoutMs?: number
  fontSet?: FontFaceLoader | null
}

// Deduplicates concurrent and completed loads per face; timeouts, rejections, and empty
// matches are evicted so a later render can retry once the stylesheet or network settles.
const fontLoadPromises = new Map<string, Promise<void>>()

export function resetFontLoadCache() {
  fontLoadPromises.clear()
}

export function formatFontLoadDescriptor(
  fontFamily: string,
  fontStyle: TextFontStyle = 'normal'
): string {
  if (fontStyle === 'bold') return `700 16px "${fontFamily}"`
  if (fontStyle === 'italic') return `italic 400 16px "${fontFamily}"`
  return `400 16px "${fontFamily}"`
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

function loadFontFaceWithTimeout(
  fontSet: FontFaceLoader,
  descriptor: string,
  timeoutMs: number
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false
    const timer = setTimeout(
      () => {
        if (settled) return
        settled = true
        resolve(false)
      },
      Math.max(0, timeoutMs)
    )

    let loadResult: Promise<ReadonlyArray<unknown>>
    try {
      loadResult = Promise.resolve(fontSet.load(descriptor))
    } catch {
      settled = true
      clearTimeout(timer)
      resolve(false)
      return
    }

    loadResult.then(
      (faces) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(Array.isArray(faces) ? faces.length > 0 : true)
      },
      () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(false)
      }
    )
  })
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
  const existing = fontLoadPromises.get(descriptor)
  if (existing) {
    await existing
    return
  }

  const timeoutMs = options?.timeoutMs ?? FONT_LOAD_TIMEOUT_MS
  const loadPromise = loadFontFaceWithTimeout(fontSet, descriptor, timeoutMs).then((loaded) => {
    if (!loaded && fontLoadPromises.get(descriptor) === loadPromise) {
      fontLoadPromises.delete(descriptor)
    }
  })

  fontLoadPromises.set(descriptor, loadPromise)
  await loadPromise
}

export async function ensureZineFontsLoaded(
  elements: ReadonlyArray<ZineElement | ZineElementDraft>,
  options?: EnsureFontOptions
): Promise<void> {
  const faces = new Map<string, { fontFamily: FontOption; fontStyle: TextFontStyle }>()

  for (const element of elements) {
    if (element.type !== 'text') continue
    if (!isWebFont(element.fontFamily)) continue

    const descriptor = formatFontLoadDescriptor(element.fontFamily, element.fontStyle)
    if (!faces.has(descriptor)) {
      faces.set(descriptor, {
        fontFamily: element.fontFamily,
        fontStyle: element.fontStyle,
      })
    }
  }

  if (faces.size === 0) return

  await Promise.all(
    Array.from(faces.values(), ({ fontFamily, fontStyle }) =>
      ensureFontLoaded(fontFamily, fontStyle, options)
    )
  )
}
