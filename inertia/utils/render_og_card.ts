import type { ZineElement, ZineState } from '~/types/zine'

const OG_WIDTH = 1200
const OG_HEIGHT = 630
const COVER_DRAW_WIDTH = 340
const COVER_DRAW_HEIGHT = Math.round(COVER_DRAW_WIDTH * (742 / 525))

function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array<ArrayBuffer> | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve(null)
        return
      }
      void blob.arrayBuffer().then(
        (buf) => resolve(new Uint8Array(buf)),
        () => resolve(null)
      )
    }, 'image/png')
  })
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []

  const lines: string[] = []
  let current = words[0]

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
      continue
    }

    if (lines.length === maxLines - 1) {
      let truncated = `${current}…`
      while (truncated.length > 1 && ctx.measureText(truncated).width > maxWidth) {
        truncated = `${truncated.slice(0, -2).trimEnd()}…`
      }
      current = truncated
      break
    }

    lines.push(current)
    current = words[i]
  }

  lines.push(current)
  return lines
}

export async function renderOgCardPng(
  state: ZineState,
  options: { title: string; authorName?: string | null; badgeText?: string }
): Promise<Uint8Array<ArrayBuffer> | null> {
  if (typeof window === 'undefined') return null

  const coverElements = (state.pageElementIds['front-cover'] ?? [])
    .map((id) => state.elements[id])
    .filter((element): element is ZineElement => Boolean(element))

  let coverCanvas: HTMLCanvasElement | null = null
  let canvas: HTMLCanvasElement | null = null

  try {
    const { renderPageCanvas } = await import('~/utils/render_page')
    coverCanvas = await renderPageCanvas(coverElements, {
      width: COVER_DRAW_WIDTH,
      pixelRatio: 2,
      pageStyle: state.pageStyles['front-cover'],
    })

    canvas = document.createElement('canvas')
    canvas.width = OG_WIDTH
    canvas.height = OG_HEIGHT
    const ctx = canvas.getContext('2d')
    if (!ctx) return null

    // Cutting-mat backdrop
    ctx.fillStyle = '#1d3f36'
    ctx.fillRect(0, 0, OG_WIDTH, OG_HEIGHT)

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)'
    ctx.lineWidth = 1
    for (let x = 0; x <= OG_WIDTH; x += 48) {
      ctx.beginPath()
      ctx.moveTo(x + 0.5, 0)
      ctx.lineTo(x + 0.5, OG_HEIGHT)
      ctx.stroke()
    }
    for (let y = 0; y <= OG_HEIGHT; y += 48) {
      ctx.beginPath()
      ctx.moveTo(0, y + 0.5)
      ctx.lineTo(OG_WIDTH, y + 0.5)
      ctx.stroke()
    }

    // Cover card on left
    const coverX = 96
    const coverY = Math.round((OG_HEIGHT - COVER_DRAW_HEIGHT) / 2)

    ctx.save()
    ctx.shadowColor = 'rgba(7, 18, 15, 0.55)'
    ctx.shadowBlur = 42
    ctx.shadowOffsetY = 18
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(coverX, coverY, COVER_DRAW_WIDTH, COVER_DRAW_HEIGHT)
    ctx.restore()

    if (coverCanvas) {
      ctx.drawImage(coverCanvas, coverX, coverY, COVER_DRAW_WIDTH, COVER_DRAW_HEIGHT)
      coverCanvas.width = 0
      coverCanvas.height = 0
      coverCanvas = null
    }

    // Right-column typography
    const textX = coverX + COVER_DRAW_WIDTH + 72
    const maxTextWidth = OG_WIDTH - textX - 80

    ctx.fillStyle = '#ff9468'
    ctx.font = '600 18px "IBM Plex Mono", ui-monospace, monospace'
    ctx.fillText((options.badgeText ?? 'DIGITAL FANZINE · 8 PAGES').toUpperCase(), textX, 178)

    const displayTitle = options.title.trim() || 'Fanzine'
    ctx.fillStyle = '#eaf1ed'
    ctx.font = '700 58px "Bricolage Grotesque", system-ui, sans-serif'
    const lines = wrapTextLines(ctx, displayTitle, maxTextWidth, 3)
    let cursorY = 252
    for (const line of lines) {
      ctx.fillText(line, textX, cursorY)
      cursorY += 68
    }

    if (options.authorName?.trim()) {
      ctx.fillStyle = '#a7bdb4'
      ctx.font = '500 26px "Instrument Sans", system-ui, sans-serif'
      ctx.fillText(options.authorName.trim(), textX, cursorY + 18)
    }

    ctx.fillStyle = '#eaf1ed'
    ctx.font = '700 24px "Bricolage Grotesque", system-ui, sans-serif'
    ctx.fillText('fanzines.app', textX, OG_HEIGHT - 84)

    return await canvasToPngBytes(canvas)
  } catch {
    return null
  } finally {
    if (coverCanvas) {
      coverCanvas.width = 0
      coverCanvas.height = 0
    }
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
  }
}
