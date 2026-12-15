import type { RectConfig } from 'konva/lib/shapes/Rect'
import {
  DEFAULT_PAGE_STYLE,
  type PAGE_COLOR_OPTIONS,
  type PageStyle,
  type PageTexture,
} from '../types/zine.js'
import { PAGE_H, PAGE_W } from './zine_layout.js'

const TEXTURE_TILE_SIZE = 256
// Below this WCAG relative luminance, light text contrasts more than dark ink.
const DARK_BACKGROUND_LUMINANCE = 0.18

// Maps each paper swatch in PAGE_COLOR_OPTIONS to its `editor.page.colors.*` key.
export const PAPER_COLOR_NAMES = {
  '#ffffff': 'white',
  '#f4f0e8': 'cream',
  '#ebe5d8': 'newsprint',
  '#dfcfb8': 'kraft',
  '#e9ff5c': 'acid',
  '#141210': 'ink',
} as const satisfies Record<(typeof PAGE_COLOR_OPTIONS)[number], string>

const textureCache = new Map<PageTexture, HTMLCanvasElement>()
const textureDataUrlCache = new Map<PageTexture, string>()

export function isDefaultPageStyle(style?: PageStyle): boolean {
  if (!style) return true

  return (
    style.backgroundColor.toLowerCase() === DEFAULT_PAGE_STYLE.backgroundColor &&
    style.texture === DEFAULT_PAGE_STYLE.texture
  )
}

export function parseHex(hex: string): string | null {
  const digits = hex.trim().replace(/^#/, '').toLowerCase()

  if (/^[\da-f]{3}$/.test(digits)) {
    return `#${[...digits].map((digit) => digit + digit).join('')}`
  }

  return /^[\da-f]{6}$/.test(digits) ? `#${digits}` : null
}

function linearizeChannel(byte: number): number {
  const value = byte / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

export function isDarkBackgroundColor(hex: string): boolean {
  const normalized = parseHex(hex)
  if (!normalized) return false

  const r = linearizeChannel(Number.parseInt(normalized.slice(1, 3), 16))
  const g = linearizeChannel(Number.parseInt(normalized.slice(3, 5), 16))
  const b = linearizeChannel(Number.parseInt(normalized.slice(5, 7), 16))
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b

  return luminance < DARK_BACKGROUND_LUMINANCE
}

// Deterministic Mulberry32 PRNG so textures look identical across renders and PDF export.
function createPrng(seed: number): () => number {
  let state = seed >>> 0

  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function fillGrainPixels(
  context: CanvasRenderingContext2D,
  nextRandom: () => number,
  options: {
    darkRgb: [number, number, number]
    darkMaxAlpha: number
    lightRgb: [number, number, number]
    lightMaxAlpha: number
    density: number
  }
) {
  const imageData = context.createImageData(TEXTURE_TILE_SIZE, TEXTURE_TILE_SIZE)
  const data = imageData.data

  for (let index = 0; index < data.length; index += 4) {
    if (nextRandom() > options.density) continue

    const isDark = nextRandom() < 0.62
    const rgb = isDark ? options.darkRgb : options.lightRgb
    const maxAlpha = isDark ? options.darkMaxAlpha : options.lightMaxAlpha

    data[index] = rgb[0]
    data[index + 1] = rgb[1]
    data[index + 2] = rgb[2]
    data[index + 3] = Math.round(nextRandom() * maxAlpha)
  }

  context.putImageData(imageData, 0, 0)
}

// Draws a dot across tile boundaries so repeated tiles never show a seam.
function drawWrappedSpeckle(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number
) {
  for (const offsetX of [-TEXTURE_TILE_SIZE, 0, TEXTURE_TILE_SIZE]) {
    const drawX = x + offsetX
    if (drawX + radius < 0 || drawX - radius > TEXTURE_TILE_SIZE) continue

    for (const offsetY of [-TEXTURE_TILE_SIZE, 0, TEXTURE_TILE_SIZE]) {
      const drawY = y + offsetY
      if (drawY + radius < 0 || drawY - radius > TEXTURE_TILE_SIZE) continue

      context.beginPath()
      context.arc(drawX, drawY, radius, 0, Math.PI * 2)
      context.fill()
    }
  }
}

// Draws a fiber segment across tile boundaries so repeated tiles stay seamless.
function drawWrappedFiber(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  dx: number,
  dy: number,
  curveX: number,
  curveY: number
) {
  for (const offsetX of [-TEXTURE_TILE_SIZE, 0, TEXTURE_TILE_SIZE]) {
    for (const offsetY of [-TEXTURE_TILE_SIZE, 0, TEXTURE_TILE_SIZE]) {
      const startX = x + offsetX
      const startY = y + offsetY
      const endX = startX + dx
      const endY = startY + dy

      if (
        Math.max(startX, endX) < -8 ||
        Math.min(startX, endX) > TEXTURE_TILE_SIZE + 8 ||
        Math.max(startY, endY) < -8 ||
        Math.min(startY, endY) > TEXTURE_TILE_SIZE + 8
      ) {
        continue
      }

      context.beginPath()
      context.moveTo(startX, startY)
      context.quadraticCurveTo(startX + curveX, startY + curveY, endX, endY)
      context.stroke()
    }
  }
}

function drawPaperGrain(context: CanvasRenderingContext2D) {
  const nextRandom = createPrng(0x50415045)

  fillGrainPixels(context, nextRandom, {
    darkRgb: [78, 68, 54],
    darkMaxAlpha: 16,
    lightRgb: [255, 250, 240],
    lightMaxAlpha: 14,
    density: 0.72,
  })

  for (let i = 0; i < 96; i++) {
    const isDark = nextRandom() < 0.7
    const alpha = (isDark ? 0.04 + nextRandom() * 0.07 : 0.04 + nextRandom() * 0.06).toFixed(3)
    context.fillStyle = isDark ? `rgba(68, 58, 44, ${alpha})` : `rgba(255, 250, 242, ${alpha})`
    drawWrappedSpeckle(
      context,
      nextRandom() * TEXTURE_TILE_SIZE,
      nextRandom() * TEXTURE_TILE_SIZE,
      0.5 + nextRandom() * 0.9
    )
  }

  context.lineCap = 'round'
  for (let i = 0; i < 28; i++) {
    const angle = nextRandom() * Math.PI * 2
    const length = 6 + nextRandom() * 12
    const isDark = nextRandom() < 0.65
    const alpha = (0.035 + nextRandom() * 0.035).toFixed(3)
    context.strokeStyle = isDark ? `rgba(74, 62, 48, ${alpha})` : `rgba(255, 248, 236, ${alpha})`
    context.lineWidth = 0.6 + nextRandom() * 0.5
    drawWrappedFiber(
      context,
      nextRandom() * TEXTURE_TILE_SIZE,
      nextRandom() * TEXTURE_TILE_SIZE,
      Math.cos(angle) * length,
      Math.sin(angle) * length,
      Math.cos(angle + 0.35) * length * 0.5,
      Math.sin(angle + 0.35) * length * 0.5
    )
  }
}

function drawNewsprint(context: CanvasRenderingContext2D) {
  const nextRandom = createPrng(0x4e455753)

  fillGrainPixels(context, nextRandom, {
    darkRgb: [56, 50, 42],
    darkMaxAlpha: 24,
    lightRgb: [246, 239, 226],
    lightMaxAlpha: 16,
    density: 0.85,
  })

  // Faint mill-direction grain streaks.
  context.lineCap = 'butt'
  for (let i = 0; i < 32; i++) {
    const y = nextRandom() * TEXTURE_TILE_SIZE
    const alpha = (0.025 + nextRandom() * 0.025).toFixed(3)
    context.strokeStyle =
      nextRandom() < 0.65 ? `rgba(52, 46, 38, ${alpha})` : `rgba(250, 244, 232, ${alpha})`
    context.lineWidth = 0.7 + nextRandom() * 0.8
    drawWrappedFiber(
      context,
      nextRandom() * TEXTURE_TILE_SIZE,
      y,
      20 + nextRandom() * 44,
      (nextRandom() - 0.5) * 2,
      12,
      (nextRandom() - 0.5) * 1.5
    )
  }

  // Recycled wood-pulp micro-flecks.
  for (let i = 0; i < 190; i++) {
    const isDark = nextRandom() < 0.78
    const alpha = (isDark ? 0.07 + nextRandom() * 0.14 : 0.05 + nextRandom() * 0.08).toFixed(3)
    context.fillStyle = isDark ? `rgba(40, 34, 26, ${alpha})` : `rgba(255, 249, 238, ${alpha})`
    drawWrappedSpeckle(
      context,
      nextRandom() * TEXTURE_TILE_SIZE,
      nextRandom() * TEXTURE_TILE_SIZE,
      0.45 + nextRandom() * 1.05
    )
  }
}

function drawKraft(context: CanvasRenderingContext2D) {
  const nextRandom = createPrng(0x4b524146)

  fillGrainPixels(context, nextRandom, {
    darkRgb: [92, 64, 38],
    darkMaxAlpha: 26,
    lightRgb: [244, 224, 196],
    lightMaxAlpha: 18,
    density: 0.82,
  })

  // Recycled cellulose fibers.
  context.lineCap = 'round'
  for (let i = 0; i < 140; i++) {
    const angle = nextRandom() * Math.PI * 2
    const length = 8 + nextRandom() * 20
    const bend = (nextRandom() - 0.5) * 0.8
    const isDark = nextRandom() < 0.62
    const alpha = (isDark ? 0.08 + nextRandom() * 0.1 : 0.06 + nextRandom() * 0.08).toFixed(3)

    context.strokeStyle = isDark ? `rgba(74, 48, 24, ${alpha})` : `rgba(248, 232, 206, ${alpha})`
    context.lineWidth = 0.6 + nextRandom() * 0.85

    drawWrappedFiber(
      context,
      nextRandom() * TEXTURE_TILE_SIZE,
      nextRandom() * TEXTURE_TILE_SIZE,
      Math.cos(angle) * length,
      Math.sin(angle) * length,
      Math.cos(angle + bend) * length * 0.5,
      Math.sin(angle + bend) * length * 0.5
    )
  }

  // Organic pulp speckles.
  for (let i = 0; i < 150; i++) {
    const isDark = nextRandom() < 0.72
    const alpha = (isDark ? 0.07 + nextRandom() * 0.13 : 0.05 + nextRandom() * 0.09).toFixed(3)
    context.fillStyle = isDark ? `rgba(62, 40, 20, ${alpha})` : `rgba(250, 236, 212, ${alpha})`
    drawWrappedSpeckle(
      context,
      nextRandom() * TEXTURE_TILE_SIZE,
      nextRandom() * TEXTURE_TILE_SIZE,
      0.5 + nextRandom() * 1.25
    )
  }
}

export function getPageTextureCanvas(texture: PageTexture): HTMLCanvasElement | null {
  if (texture === 'none') return null
  if (typeof document === 'undefined') return null

  const cached = textureCache.get(texture)
  if (cached) return cached

  const canvas = document.createElement('canvas')
  canvas.width = TEXTURE_TILE_SIZE
  canvas.height = TEXTURE_TILE_SIZE

  const context = canvas.getContext('2d')
  if (!context) {
    canvas.width = 0
    canvas.height = 0
    return null
  }

  switch (texture) {
    case 'paper-grain':
      drawPaperGrain(context)
      break
    case 'newsprint':
      drawNewsprint(context)
      break
    case 'kraft':
      drawKraft(context)
      break
  }

  textureCache.set(texture, canvas)
  return canvas
}

export function getPageTextureDataUrl(texture: PageTexture): string | null {
  if (texture === 'none') return null

  const cached = textureDataUrlCache.get(texture)
  if (cached) return cached

  const canvas = getPageTextureCanvas(texture)
  if (!canvas) return null

  const dataUrl = canvas.toDataURL('image/png')
  textureDataUrlCache.set(texture, dataUrl)
  return dataUrl
}

export function clearPageTextureCache() {
  textureCache.clear()
  textureDataUrlCache.clear()
}

export function pageBackgroundRectConfig(
  style: PageStyle = DEFAULT_PAGE_STYLE,
  options: { name?: string; listening?: boolean } = {}
): RectConfig {
  return {
    x: 0,
    y: 0,
    width: PAGE_W,
    height: PAGE_H,
    fill: style.backgroundColor || DEFAULT_PAGE_STYLE.backgroundColor,
    listening: options.listening ?? false,
    ...(options.name ? { name: options.name } : {}),
  }
}

export function pageTextureRectConfig(style: PageStyle = DEFAULT_PAGE_STYLE): RectConfig | null {
  const textureCanvas = getPageTextureCanvas(style.texture)
  if (!textureCanvas) return null

  return {
    x: 0,
    y: 0,
    width: PAGE_W,
    height: PAGE_H,
    // Konva's runtime accepts HTMLCanvasElement in createPattern (see Shape.fillPatternImage),
    // though ShapeConfig types only HTMLImageElement.
    fillPatternImage: textureCanvas as unknown as HTMLImageElement,
    fillPatternRepeat: 'repeat',
    fillPatternScaleX: 1,
    fillPatternScaleY: 1,
    listening: false,
  }
}
