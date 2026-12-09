import { PAGE_IDS, type PageId, type ZineElement, type ZineState } from '../types/zine.js'
import { ensureZineFontsLoaded } from './zine_fonts.js'
import { createZipArchive, type ZipEntry } from './zip.js'
import {
  PAGE_H,
  PAGE_W,
  READING_SPREADS,
  SOCIAL_CAROUSEL_FILENAME,
  type SocialCarouselAspect,
  type SocialCarouselBackdrop,
} from './zine_layout.js'

export { SOCIAL_CAROUSEL_FILENAME, type SocialCarouselAspect, type SocialCarouselBackdrop }

export const SOCIAL_CAROUSEL_BACKDROPS: Record<SocialCarouselBackdrop, string> = {
  studio: '#100e0d',
  paper: '#ede7da',
  white: '#ffffff',
}

export const SOCIAL_COVER_EDGE_WIDTH = 14

export type SocialBookAppearance = {
  shadowColor: string
  shadowBlur: number
  shadowOffsetY: number
  borderColor: string
}

export const SOCIAL_BOOK_APPEARANCES: Record<SocialCarouselBackdrop, SocialBookAppearance> = {
  studio: {
    shadowColor: 'rgba(0, 0, 0, 0.65)',
    shadowBlur: 48,
    shadowOffsetY: 20,
    borderColor: 'rgba(255, 255, 255, 0.10)',
  },
  paper: {
    shadowColor: 'rgba(11, 10, 9, 0.22)',
    shadowBlur: 38,
    shadowOffsetY: 16,
    borderColor: 'rgba(11, 10, 9, 0.08)',
  },
  white: {
    shadowColor: 'rgba(11, 10, 9, 0.16)',
    shadowBlur: 38,
    shadowOffsetY: 16,
    borderColor: 'rgba(11, 10, 9, 0.08)',
  },
}

export function getSocialSpineWidth(pageWidth: number): number {
  return Math.max(24, Math.round(pageWidth * 0.075))
}

const SLIDE_PADDING_RATIO = 0.085
const SLIDE_RENDER_PIXEL_RATIO = 2

const SLIDE_FILENAMES = [
  '01-cover.png',
  '02-spread-1-2.png',
  '03-spread-3-4.png',
  '04-spread-5-6.png',
  '05-back-cover.png',
] as const

export type SocialSlideSize = {
  width: number
  height: number
}

export type SocialSlideSpec = {
  filename: string
  pageIds: readonly PageId[]
  width: number
  height: number
  pageWidth: number
  pageHeight: number
  x: number
  y: number
}

export type ExportSocialCarouselOptions = {
  aspect?: SocialCarouselAspect
  backdrop?: SocialCarouselBackdrop
  filename?: string
}

export function getSocialSlideSize(aspect: SocialCarouselAspect): SocialSlideSize {
  if (aspect === '1:1') {
    return { width: 1080, height: 1080 }
  }

  if (aspect === '9:16') {
    return { width: 1080, height: 1920 }
  }

  return { width: 1080, height: 1350 }
}

export function getSocialCarouselSlides(aspect: SocialCarouselAspect): SocialSlideSpec[] {
  const { width, height } = getSocialSlideSize(aspect)
  const panelRatio = PAGE_W / PAGE_H
  const paddingX = width * SLIDE_PADDING_RATIO
  const paddingY = height * SLIDE_PADDING_RATIO
  const availableWidth = width - paddingX * 2
  const availableHeight = height - paddingY * 2

  return READING_SPREADS.map(([left, right], index) => {
    const pageIds = [left, right].filter((pageId): pageId is PageId => pageId !== null)
    const count = pageIds.length
    const footprintRatio = count * panelRatio

    const isHeightLimited = availableWidth / availableHeight > footprintRatio
    const pageHeight = isHeightLimited ? availableHeight : availableWidth / footprintRatio
    const pageWidth = pageHeight * panelRatio
    const totalWidth = pageWidth * count

    return {
      filename: SLIDE_FILENAMES[index],
      pageIds,
      width,
      height,
      pageWidth,
      pageHeight,
      x: (width - totalWidth) / 2,
      y: (height - pageHeight) / 2,
    }
  })
}

function getPageElements(state: ZineState, pageId: PageId): ZineElement[] {
  return state.pageElementIds[pageId]
    .map((id) => state.elements[id])
    .filter((element): element is ZineElement => Boolean(element))
}

function drawBookShadow(
  ctx: CanvasRenderingContext2D,
  spec: SocialSlideSpec,
  backdrop: SocialCarouselBackdrop
) {
  const totalWidth = spec.pageWidth * spec.pageIds.length
  const appearance = SOCIAL_BOOK_APPEARANCES[backdrop]

  ctx.save()
  ctx.shadowColor = appearance.shadowColor
  ctx.shadowBlur = appearance.shadowBlur
  ctx.shadowOffsetX = 0
  ctx.shadowOffsetY = appearance.shadowOffsetY
  ctx.fillStyle = SOCIAL_CAROUSEL_BACKDROPS[backdrop]
  ctx.fillRect(spec.x, spec.y, totalWidth, spec.pageHeight)
  ctx.restore()
}

function drawSpineShading(
  ctx: CanvasRenderingContext2D,
  spec: SocialSlideSpec,
  backdrop: SocialCarouselBackdrop
) {
  const totalWidth = spec.pageWidth * spec.pageIds.length

  if (spec.pageIds.length === 2) {
    const spineWidth = getSocialSpineWidth(spec.pageWidth)
    const spineLeft = spec.x + spec.pageWidth - spineWidth / 2
    const gradient = ctx.createLinearGradient(spineLeft, 0, spineLeft + spineWidth, 0)
    gradient.addColorStop(0, 'rgba(11, 10, 9, 0)')
    gradient.addColorStop(0.34, 'rgba(11, 10, 9, 0.08)')
    gradient.addColorStop(0.49, 'rgba(11, 10, 9, 0.22)')
    gradient.addColorStop(0.5, 'rgba(11, 10, 9, 0.30)')
    gradient.addColorStop(0.54, 'rgba(11, 10, 9, 0.12)')
    gradient.addColorStop(0.68, 'rgba(11, 10, 9, 0.05)')
    gradient.addColorStop(1, 'rgba(11, 10, 9, 0)')

    ctx.fillStyle = gradient
    ctx.fillRect(spineLeft, spec.y, spineWidth, spec.pageHeight)
  } else if (spec.pageIds[0] === 'front-cover') {
    const gradient = ctx.createLinearGradient(spec.x, 0, spec.x + SOCIAL_COVER_EDGE_WIDTH, 0)
    gradient.addColorStop(0, 'rgba(11, 10, 9, 0.18)')
    gradient.addColorStop(1, 'rgba(11, 10, 9, 0)')

    ctx.fillStyle = gradient
    ctx.fillRect(spec.x, spec.y, SOCIAL_COVER_EDGE_WIDTH, spec.pageHeight)
  } else if (spec.pageIds[0] === 'back-cover') {
    const edgeStart = spec.x + totalWidth - SOCIAL_COVER_EDGE_WIDTH
    const gradient = ctx.createLinearGradient(edgeStart, 0, edgeStart + SOCIAL_COVER_EDGE_WIDTH, 0)
    gradient.addColorStop(0, 'rgba(11, 10, 9, 0)')
    gradient.addColorStop(1, 'rgba(11, 10, 9, 0.18)')

    ctx.fillStyle = gradient
    ctx.fillRect(edgeStart, spec.y, SOCIAL_COVER_EDGE_WIDTH, spec.pageHeight)
  }

  ctx.save()
  ctx.strokeStyle = SOCIAL_BOOK_APPEARANCES[backdrop].borderColor
  ctx.lineWidth = 1
  ctx.strokeRect(spec.x + 0.5, spec.y + 0.5, totalWidth - 1, spec.pageHeight - 1)
  ctx.restore()
}

function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode carousel slide as PNG'))
        return
      }

      void blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject)
    }, 'image/png')
  })
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.display = 'none'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 40_000)
}

export async function exportSocialCarouselZip(
  state: ZineState,
  options: ExportSocialCarouselOptions = {}
) {
  if (typeof window === 'undefined') return

  const aspect = options.aspect ?? '4:5'
  const backdrop = options.backdrop ?? 'studio'
  const specs = getSocialCarouselSlides(aspect)
  if (specs.length === 0) return

  const allElements = PAGE_IDS.flatMap((pageId) => getPageElements(state, pageId))
  await ensureZineFontsLoaded(allElements)

  const { renderPageCanvas } = await import('./render_page.js')
  const entries: ZipEntry[] = []

  const { width, height } = getSocialSlideSize(aspect)
  const slideCanvas = document.createElement('canvas')
  slideCanvas.width = width
  slideCanvas.height = height

  try {
    const ctx = slideCanvas.getContext('2d')
    if (!ctx) {
      throw new Error('Could not acquire 2D canvas context for social carousel export')
    }

    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    for (const spec of specs) {
      ctx.clearRect(0, 0, spec.width, spec.height)
      ctx.fillStyle = SOCIAL_CAROUSEL_BACKDROPS[backdrop]
      ctx.fillRect(0, 0, spec.width, spec.height)

      drawBookShadow(ctx, spec, backdrop)

      for (const [pageIndex, pageId] of spec.pageIds.entries()) {
        const pageCanvas = await renderPageCanvas(getPageElements(state, pageId), {
          width: spec.pageWidth,
          pixelRatio: SLIDE_RENDER_PIXEL_RATIO,
          pageStyle: state.pageStyles[pageId],
        })
        if (!pageCanvas) return

        try {
          ctx.drawImage(
            pageCanvas,
            spec.x + pageIndex * spec.pageWidth,
            spec.y,
            spec.pageWidth,
            spec.pageHeight
          )
        } finally {
          pageCanvas.width = 0
          pageCanvas.height = 0
        }
      }

      drawSpineShading(ctx, spec, backdrop)

      const pngBytes = await canvasToPngBytes(slideCanvas)
      entries.push({
        name: spec.filename,
        data: pngBytes,
      })
    }
  } finally {
    slideCanvas.width = 0
    slideCanvas.height = 0
  }

  const zipBytes = createZipArchive(entries)
  const blob = new Blob([zipBytes], { type: 'application/zip' })
  triggerBlobDownload(blob, options.filename ?? SOCIAL_CAROUSEL_FILENAME)
}
