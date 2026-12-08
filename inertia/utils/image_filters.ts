import { DEFAULT_RISOGRAPH_COLOR, type ImageFilter, type RISOGRAPH_COLORS } from '../types/zine.js'
import { parseHex } from './page_background.js'

const MAX_FILTER_LONG_EDGE = 1600
const MAX_FILTER_CACHE_ENTRIES = 16
const INK_RGB: readonly [number, number, number] = [11, 10, 9]
const PAPER_RGB: readonly [number, number, number] = [255, 255, 255]
const COS_45 = Math.SQRT1_2
const SIN_45 = Math.SQRT1_2
const COS_30 = Math.cos(Math.PI / 6)
const SIN_30 = Math.sin(Math.PI / 6)

// Maps each risograph drum swatch in RISOGRAPH_COLORS to its `editor.inspector.risographColors.*` key.
export const RISOGRAPH_COLOR_NAMES = {
  '#d22f3c': 'red',
  '#1f57c3': 'blue',
  '#ff6b2b': 'orange',
  '#1b8a5a': 'green',
  '#0b0a09': 'black',
} as const satisfies Record<(typeof RISOGRAPH_COLORS)[number], string>

const filteredImageCache = new Map<string, HTMLCanvasElement>()

export function resolveRisographColor(hex?: string): string {
  if (!hex) return DEFAULT_RISOGRAPH_COLOR
  return parseHex(hex) ?? DEFAULT_RISOGRAPH_COLOR
}

function hexToRgb(hex: string): [number, number, number] {
  const normalized = resolveRisographColor(hex)
  return [
    Number.parseInt(normalized.slice(1, 3), 16),
    Number.parseInt(normalized.slice(3, 5), 16),
    Number.parseInt(normalized.slice(5, 7), 16),
  ]
}

function clampByte(value: number): number {
  if (value <= 0) return 0
  if (value >= 255) return 255
  return Math.round(value)
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

// Pure coordinate hash in [0, 1) so risograph grain stays identical across live canvas and PDF.
function coordinateHash(x: number, y: number): number {
  let h = (Math.imul(x + 1, 374761393) + Math.imul(y + 1, 668265263)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h = h ^ (h >>> 16)
  return (h >>> 0) / 4294967296
}

function applyBw(pixels: Uint8ClampedArray) {
  for (let i = 0; i < pixels.length; i += 4) {
    const lum = clampByte(luminance(pixels[i], pixels[i + 1], pixels[i + 2]))
    pixels[i] = lum
    pixels[i + 1] = lum
    pixels[i + 2] = lum
  }
}

function applyHighContrast(pixels: Uint8ClampedArray) {
  for (let i = 0; i < pixels.length; i += 4) {
    const lum = luminance(pixels[i], pixels[i + 1], pixels[i + 2]) / 255
    const paper = smoothstep(0.32, 0.64, lum)
    pixels[i] = clampByte(INK_RGB[0] + (PAPER_RGB[0] - INK_RGB[0]) * paper)
    pixels[i + 1] = clampByte(INK_RGB[1] + (PAPER_RGB[1] - INK_RGB[1]) * paper)
    pixels[i + 2] = clampByte(INK_RGB[2] + (PAPER_RGB[2] - INK_RGB[2]) * paper)
  }
}

function halftoneDotCoverage(
  x: number,
  y: number,
  darkness: number,
  cellSize: number,
  cosAngle: number,
  sinAngle: number
): number {
  if (darkness <= 0.01) return 0
  if (darkness >= 0.99) return 1

  const rx = x * cosAngle + y * sinAngle
  const ry = -x * sinAngle + y * cosAngle
  const cx = (Math.floor(rx / cellSize) + 0.5) * cellSize
  const cy = (Math.floor(ry / cellSize) + 0.5) * cellSize
  const dx = rx - cx
  const dy = ry - cy
  const dist = Math.hypot(dx, dy)
  const radius = Math.sqrt(darkness) * cellSize * 0.64

  return 1 - smoothstep(radius - 0.5, radius + 0.5, dist)
}

function applyHalftone(pixels: Uint8ClampedArray, width: number, height: number) {
  const cellSize = Math.max(4, Math.round(Math.max(width, height) / 110))

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4

    for (let x = 0; x < width; x++) {
      const i = rowOffset + x * 4
      const darkness = 1 - luminance(pixels[i], pixels[i + 1], pixels[i + 2]) / 255
      const ink = halftoneDotCoverage(x, y, darkness, cellSize, COS_45, SIN_45)

      pixels[i] = clampByte(PAPER_RGB[0] + (INK_RGB[0] - PAPER_RGB[0]) * ink)
      pixels[i + 1] = clampByte(PAPER_RGB[1] + (INK_RGB[1] - PAPER_RGB[1]) * ink)
      pixels[i + 2] = clampByte(PAPER_RGB[2] + (INK_RGB[2] - PAPER_RGB[2]) * ink)
    }
  }
}

function applyRisograph(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  risographColor?: string
) {
  const cellSize = Math.max(4, Math.round(Math.max(width, height) / 115))
  const inkRgb = hexToRgb(resolveRisographColor(risographColor))

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4

    for (let x = 0; x < width; x++) {
      const i = rowOffset + x * 4
      const baseDarkness = 1 - luminance(pixels[i], pixels[i + 1], pixels[i + 2]) / 255

      if (baseDarkness <= 0.01) {
        pixels[i] = PAPER_RGB[0]
        pixels[i + 1] = PAPER_RGB[1]
        pixels[i + 2] = PAPER_RGB[2]
        continue
      }

      const grain = (coordinateHash(x, y) - 0.5) * 0.1
      const darkness = Math.max(0, Math.min(1, baseDarkness + grain))
      const dot = halftoneDotCoverage(x, y, darkness, cellSize, COS_30, SIN_30)
      const inkTexture = 0.92 + coordinateHash(x + 17, y + 31) * 0.08
      const ink = Math.max(0, Math.min(1, dot * inkTexture))

      pixels[i] = clampByte(PAPER_RGB[0] + (inkRgb[0] - PAPER_RGB[0]) * ink)
      pixels[i + 1] = clampByte(PAPER_RGB[1] + (inkRgb[1] - PAPER_RGB[1]) * ink)
      pixels[i + 2] = clampByte(PAPER_RGB[2] + (inkRgb[2] - PAPER_RGB[2]) * ink)
    }
  }
}

export function applyImagePixelFilter(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  filter: Exclude<ImageFilter, 'none'>,
  risographColor?: string
) {
  if (width <= 0 || height <= 0 || pixels.length === 0) return

  switch (filter) {
    case 'bw':
      applyBw(pixels)
      return
    case 'high-contrast':
      applyHighContrast(pixels)
      return
    case 'halftone':
      applyHalftone(pixels, width, height)
      return
    case 'risograph':
      applyRisograph(pixels, width, height, risographColor)
      return
  }
}

function buildFilterCacheKey(
  src: string,
  filter: Exclude<ImageFilter, 'none'>,
  risographColor?: string
): string {
  const colorKey = filter === 'risograph' ? resolveRisographColor(risographColor) : ''
  return `${src}|${filter}|${colorKey}`
}

export function getFilteredImageSource(
  image: HTMLImageElement,
  src: string,
  filter?: ImageFilter,
  risographColor?: string
): HTMLImageElement | HTMLCanvasElement {
  if (!filter || filter === 'none') return image
  if (typeof document === 'undefined') return image

  const key = buildFilterCacheKey(src, filter, risographColor)
  const cached = filteredImageCache.get(key)
  if (cached) {
    filteredImageCache.delete(key)
    filteredImageCache.set(key, cached)
    return cached
  }

  const sourceWidth = image.naturalWidth || image.width
  const sourceHeight = image.naturalHeight || image.height
  if (sourceWidth <= 0 || sourceHeight <= 0) return image

  const longEdge = Math.max(sourceWidth, sourceHeight)
  const scale = longEdge > MAX_FILTER_LONG_EDGE ? MAX_FILTER_LONG_EDGE / longEdge : 1
  const width = Math.max(1, Math.round(sourceWidth * scale))
  const height = Math.max(1, Math.round(sourceHeight * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return image

  context.drawImage(image, 0, 0, width, height)
  const imageData = context.getImageData(0, 0, width, height)
  applyImagePixelFilter(imageData.data, width, height, filter, risographColor)
  context.putImageData(imageData, 0, 0)

  if (filteredImageCache.size >= MAX_FILTER_CACHE_ENTRIES) {
    const oldestKey = filteredImageCache.keys().next().value
    if (oldestKey !== undefined) filteredImageCache.delete(oldestKey)
  }

  filteredImageCache.set(key, canvas)
  return canvas
}

export function forgetFilteredImages(src: string) {
  const prefix = `${src}|`
  for (const key of filteredImageCache.keys()) {
    if (!key.startsWith(prefix)) continue
    filteredImageCache.delete(key)
  }
}

export function clearFilteredImages() {
  filteredImageCache.clear()
}
