import {
  PAGE_IDS,
  type PageId,
  type PageStyle,
  type RectElement,
  type TextElement,
  type ZineElement,
  type ZineElementDraft,
  type ZineState,
} from '../types/zine.js'
import { PAGE_H, PAGE_W, SAFE_MARGIN } from './zine_layout.js'

export const HOUSE_ZINE_TEMPLATE_ID = 'house' as const

export const HOUSE_ZINE_PDF_IMAGE_SRCS = [
  '/images/house/cover.webp',
  '/images/house/arch.webp',
  '/images/house/market.webp',
  '/images/house/bar.webp',
] as const

export type HouseZineCopy = {
  p1Title: string
  p1Footer: string
  p2Title: string
  p2Body: string
  p2Spec: string
  p3Title: string
  p3Body: string
  p4Title: string
  p4Body: string
  p5Title: string
  p5Body: string
  p5BackLabel: string
  p5FrontLabel: string
  p6Title: string
  p6StepA: string
  p6StepB: string
  p6StepC: string
  p7Title: string
  p7Body: string
  p8Title: string
  p8Url: string
  p8Body: string
}

export function buildHouseZineCopy(
  t: (key: string) => string,
  pageShortLabel: (pageId: PageId) => string
): HouseZineCopy {
  return {
    p1Title: t('home.houseZine.p1Title'),
    p1Footer: t('home.houseZine.p1Footer'),
    p2Title: t('home.houseZine.p2Title'),
    p2Body: t('home.houseZine.p2Body'),
    p2Spec: t('home.houseZine.p2Spec'),
    p3Title: t('home.houseZine.p3Title'),
    p3Body: t('home.houseZine.p3Body'),
    p4Title: t('home.houseZine.p4Title'),
    p4Body: t('home.houseZine.p4Body'),
    p5Title: t('home.houseZine.p5Title'),
    p5Body: t('home.houseZine.p5Body'),
    p5BackLabel: pageShortLabel('back-cover'),
    p5FrontLabel: pageShortLabel('front-cover'),
    p6Title: t('home.houseZine.p6Title'),
    p6StepA: t('home.houseZine.p6StepA'),
    p6StepB: t('home.houseZine.p6StepB'),
    p6StepC: t('home.houseZine.p6StepC'),
    p7Title: t('home.houseZine.p7Title'),
    p7Body: t('home.houseZine.p7Body'),
    p8Title: t('home.houseZine.p8Title'),
    p8Url: 'fanzines.app',
    p8Body: t('home.houseZine.p8Body'),
  }
}

// Builds the 8-page drafts and page styles for "Número 0 · La hoja de la casa", shared by
// the Home PDF export and the `/editor?template=house` starter.
export function createHouseZineDrafts(copy: HouseZineCopy): {
  pages: Record<PageId, ZineElementDraft[]>
  pageStyles: Record<PageId, PageStyle>
} {
  const pages = {} as Record<PageId, ZineElementDraft[]>
  const pageStyles = {} as Record<PageId, PageStyle>

  for (const pageId of PAGE_IDS) {
    pages[pageId] = []
    pageStyles[pageId] = { backgroundColor: '#ffffff', texture: 'paper-grain' }
  }

  pageStyles.p5 = { backgroundColor: '#e8612f', texture: 'paper-grain' }
  pageStyles['back-cover'] = { backgroundColor: '#151716', texture: 'paper-grain' }

  const pad = SAFE_MARGIN + 24
  const innerW = PAGE_W - pad * 2

  function addRect(pageId: PageId, attrs: Omit<RectElement, 'id' | 'type' | 'pageId'>) {
    pages[pageId].push({ type: 'rect', ...attrs })
  }

  function addText(pageId: PageId, attrs: Omit<TextElement, 'id' | 'type' | 'pageId'>) {
    pages[pageId].push({ type: 'text', ...attrs })
  }

  // Page 1 (Front cover)
  addRect('front-cover', {
    x: 0,
    y: 0,
    width: PAGE_W,
    height: Math.round(PAGE_H * 0.72),
    rotation: 0,
    opacity: 1,
    fill: '#e3e4e1',
    stroke: 'transparent',
    strokeWidth: 0,
    fillImage: {
      src: '/images/house/cover.webp',
      fileName: 'cover.webp',
      naturalWidth: 960,
      naturalHeight: 1708,
      filter: 'none',
    },
  })
  addText('front-cover', {
    x: pad,
    y: Math.round(PAGE_H * 0.76),
    width: innerW,
    height: 180,
    rotation: 0,
    opacity: 1,
    text: copy.p1Title,
    fontFamily: 'Bricolage Grotesque',
    fontSize: 64,
    fontStyle: 'bold',
    fill: '#151716',
    align: 'left',
    lineHeight: 1.05,
  })
  addText('front-cover', {
    x: pad,
    y: PAGE_H - 96,
    width: innerW,
    height: 44,
    rotation: 0,
    opacity: 1,
    text: copy.p1Footer,
    fontFamily: 'IBM Plex Mono',
    fontSize: 28,
    fontStyle: 'normal',
    fill: '#6c706d',
    align: 'left',
    lineHeight: 1.2,
  })

  // Page 2 (p1)
  addText('p1', {
    x: pad,
    y: pad,
    width: innerW,
    height: 44,
    rotation: 0,
    opacity: 1,
    text: '02',
    fontFamily: 'IBM Plex Mono',
    fontSize: 30,
    fontStyle: 'normal',
    fill: '#6c706d',
    align: 'left',
    lineHeight: 1.2,
  })
  addText('p1', {
    x: pad,
    y: pad + 72,
    width: innerW,
    height: 220,
    rotation: 0,
    opacity: 1,
    text: copy.p2Title,
    fontFamily: 'Bricolage Grotesque',
    fontSize: 78,
    fontStyle: 'bold',
    fill: '#151716',
    align: 'left',
    lineHeight: 1.02,
  })
  addText('p1', {
    x: pad,
    y: pad + 310,
    width: innerW,
    height: 360,
    rotation: 0,
    opacity: 1,
    text: copy.p2Body,
    fontFamily: 'Instrument Sans',
    fontSize: 38,
    fontStyle: 'normal',
    fill: '#151716',
    align: 'left',
    lineHeight: 1.45,
  })
  addText('p1', {
    x: pad,
    y: PAGE_H - 96,
    width: innerW,
    height: 44,
    rotation: 0,
    opacity: 1,
    text: copy.p2Spec,
    fontFamily: 'IBM Plex Mono',
    fontSize: 28,
    fontStyle: 'normal',
    fill: '#6c706d',
    align: 'left',
    lineHeight: 1.2,
  })

  // Page 3 (p2)
  addText('p2', {
    x: pad,
    y: pad,
    width: innerW,
    height: 44,
    rotation: 0,
    opacity: 1,
    text: '03',
    fontFamily: 'IBM Plex Mono',
    fontSize: 30,
    fontStyle: 'normal',
    fill: '#6c706d',
    align: 'left',
    lineHeight: 1.2,
  })
  addText('p2', {
    x: pad,
    y: pad + 72,
    width: innerW,
    height: 210,
    rotation: 0,
    opacity: 1,
    text: copy.p3Title,
    fontFamily: 'Bricolage Grotesque',
    fontSize: 72,
    fontStyle: 'bold',
    fill: '#151716',
    align: 'left',
    lineHeight: 1.04,
  })
  addText('p2', {
    x: pad,
    y: pad + 296,
    width: innerW,
    height: 280,
    rotation: 0,
    opacity: 1,
    text: copy.p3Body,
    fontFamily: 'Instrument Sans',
    fontSize: 36,
    fontStyle: 'normal',
    fill: '#151716',
    align: 'left',
    lineHeight: 1.45,
  })
  const swatchGap = 24
  const swatchW = Math.floor((innerW - swatchGap * 2) / 3)
  const swatchY = PAGE_H - pad - 290
  addRect('p2', {
    x: pad,
    y: swatchY,
    width: swatchW,
    height: 290,
    rotation: 0,
    opacity: 1,
    fill: '#e8612f',
    stroke: 'transparent',
    strokeWidth: 0,
  })
  addRect('p2', {
    x: pad + swatchW + swatchGap,
    y: swatchY,
    width: swatchW,
    height: 290,
    rotation: 0,
    opacity: 1,
    fill: '#e3e4e1',
    stroke: 'transparent',
    strokeWidth: 0,
    fillImage: {
      src: '/images/house/arch.webp',
      fileName: 'arch.webp',
      naturalWidth: 480,
      naturalHeight: 640,
      filter: 'none',
    },
  })
  addRect('p2', {
    x: pad + (swatchW + swatchGap) * 2,
    y: swatchY,
    width: swatchW,
    height: 290,
    rotation: 0,
    opacity: 1,
    fill: '#1d3f36',
    stroke: 'transparent',
    strokeWidth: 0,
  })

  // Page 4 (p3)
  addRect('p3', {
    x: 0,
    y: 0,
    width: PAGE_W,
    height: Math.round(PAGE_H * 0.68),
    rotation: 0,
    opacity: 1,
    fill: '#e3e4e1',
    stroke: 'transparent',
    strokeWidth: 0,
    fillImage: {
      src: '/images/house/market.webp',
      fileName: 'market.webp',
      naturalWidth: 1040,
      naturalHeight: 832,
      filter: 'none',
    },
  })
  addText('p3', {
    x: pad,
    y: Math.round(PAGE_H * 0.72),
    width: innerW,
    height: 160,
    rotation: 0,
    opacity: 1,
    text: copy.p4Title,
    fontFamily: 'Bricolage Grotesque',
    fontSize: 60,
    fontStyle: 'bold',
    fill: '#151716',
    align: 'left',
    lineHeight: 1.08,
  })
  addText('p3', {
    x: pad,
    y: Math.round(PAGE_H * 0.87),
    width: innerW,
    height: 110,
    rotation: 0,
    opacity: 1,
    text: copy.p4Body,
    fontFamily: 'Instrument Sans',
    fontSize: 36,
    fontStyle: 'normal',
    fill: '#6c706d',
    align: 'left',
    lineHeight: 1.35,
  })

  // Page 5 (p4)
  addText('p4', {
    x: pad,
    y: pad,
    width: innerW,
    height: 44,
    rotation: 0,
    opacity: 1,
    text: '05',
    fontFamily: 'IBM Plex Mono',
    fontSize: 30,
    fontStyle: 'normal',
    fill: '#6c706d',
    align: 'left',
    lineHeight: 1.2,
  })
  addText('p4', {
    x: pad,
    y: pad + 72,
    width: innerW,
    height: 220,
    rotation: 0,
    opacity: 1,
    text: copy.p5Title,
    fontFamily: 'Bricolage Grotesque',
    fontSize: 68,
    fontStyle: 'bold',
    fill: '#151716',
    align: 'left',
    lineHeight: 1.05,
  })
  addText('p4', {
    x: pad,
    y: pad + 310,
    width: innerW,
    height: 240,
    rotation: 0,
    opacity: 1,
    text: copy.p5Body,
    fontFamily: 'Instrument Sans',
    fontSize: 36,
    fontStyle: 'normal',
    fill: '#151716',
    align: 'left',
    lineHeight: 1.45,
  })
  const gridW = innerW
  const gridH = Math.round((gridW * 210) / 297)
  const cellW = Math.floor(gridW / 4)
  const cellH = Math.floor(gridH / 2)
  const gridY = PAGE_H - pad - cellH * 2
  const gridCells = [
    ['6', '5', '4', '3'],
    [copy.p5BackLabel, copy.p5FrontLabel, '1', '2'],
  ]
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 4; col++) {
      const cx = pad + col * cellW
      const cy = gridY + row * cellH
      const isCover = row === 1 && col === 1
      const isWord = row === 1 && col < 2
      addRect('p4', {
        x: cx,
        y: cy,
        width: cellW,
        height: cellH,
        rotation: 0,
        opacity: 1,
        fill: isCover ? '#fce7df' : '#ffffff',
        stroke: '#00a3ff',
        strokeWidth: 3,
      })
      const isTopRow = row === 0
      addText('p4', {
        x: isTopRow ? cx + cellW : cx,
        y: isTopRow
          ? cy + Math.round(cellH / 2 + 22)
          : cy + Math.round(cellH / 2 - (isWord ? 14 : 22)),
        width: cellW,
        height: 48,
        rotation: isTopRow ? 180 : 0,
        opacity: 1,
        text: isWord ? gridCells[row][col].toUpperCase() : gridCells[row][col],
        fontFamily: isWord ? 'IBM Plex Mono' : 'Bricolage Grotesque',
        fontSize: isWord ? 24 : 38,
        fontStyle: 'bold',
        fill: isCover ? '#d35223' : isTopRow ? '#6c706d' : '#151716',
        align: 'center',
        lineHeight: 1.1,
      })
    }
  }
  addRect('p4', {
    x: pad,
    y: gridY,
    width: cellW * 4,
    height: cellH * 2,
    rotation: 0,
    opacity: 1,
    fill: 'transparent',
    stroke: '#151716',
    strokeWidth: 4,
  })
  addRect('p4', {
    x: pad + cellW,
    y: gridY + cellH - 3,
    width: cellW * 2,
    height: 6,
    rotation: 0,
    opacity: 1,
    fill: '#e8612f',
    stroke: 'transparent',
    strokeWidth: 0,
  })

  // Page 6 (p5 — orange accent page)
  addText('p5', {
    x: pad,
    y: pad,
    width: innerW,
    height: 44,
    rotation: 0,
    opacity: 1,
    text: '06',
    fontFamily: 'IBM Plex Mono',
    fontSize: 30,
    fontStyle: 'normal',
    fill: '#151716',
    align: 'left',
    lineHeight: 1.2,
  })
  addText('p5', {
    x: pad,
    y: pad + 72,
    width: innerW,
    height: 240,
    rotation: 0,
    opacity: 1,
    text: copy.p6Title,
    fontFamily: 'Bricolage Grotesque',
    fontSize: 74,
    fontStyle: 'bold',
    fill: '#151716',
    align: 'left',
    lineHeight: 1.02,
  })
  const foldSteps = [`a   ${copy.p6StepA}`, `b   ${copy.p6StepB}`, `c   ${copy.p6StepC}`]
  foldSteps.forEach((line, index) => {
    addText('p5', {
      x: pad,
      y: PAGE_H - pad - 280 + index * 92,
      width: innerW,
      height: 68,
      rotation: 0,
      opacity: 1,
      text: line,
      fontFamily: 'Instrument Sans',
      fontSize: 40,
      fontStyle: 'bold',
      fill: '#151716',
      align: 'left',
      lineHeight: 1.2,
    })
  })

  // Page 7 (p6)
  addRect('p6', {
    x: 0,
    y: 0,
    width: PAGE_W,
    height: Math.round(PAGE_H * 0.68),
    rotation: 0,
    opacity: 1,
    fill: '#e3e4e1',
    stroke: 'transparent',
    strokeWidth: 0,
    fillImage: {
      src: '/images/house/bar.webp',
      fileName: 'bar.webp',
      naturalWidth: 960,
      naturalHeight: 768,
      filter: 'none',
    },
  })
  addText('p6', {
    x: pad,
    y: Math.round(PAGE_H * 0.72),
    width: innerW,
    height: 110,
    rotation: 0,
    opacity: 1,
    text: copy.p7Title,
    fontFamily: 'Bricolage Grotesque',
    fontSize: 60,
    fontStyle: 'bold',
    fill: '#151716',
    align: 'left',
    lineHeight: 1.08,
  })
  addText('p6', {
    x: pad,
    y: Math.round(PAGE_H * 0.83),
    width: innerW,
    height: 160,
    rotation: 0,
    opacity: 1,
    text: copy.p7Body,
    fontFamily: 'Instrument Sans',
    fontSize: 36,
    fontStyle: 'normal',
    fill: '#151716',
    align: 'left',
    lineHeight: 1.38,
  })

  // Page 8 (Back cover — ink black)
  addText('back-cover', {
    x: pad,
    y: pad,
    width: innerW,
    height: 44,
    rotation: 0,
    opacity: 1,
    text: '08',
    fontFamily: 'IBM Plex Mono',
    fontSize: 30,
    fontStyle: 'normal',
    fill: '#9ca39f',
    align: 'left',
    lineHeight: 1.2,
  })
  addText('back-cover', {
    x: pad,
    y: PAGE_H - pad - 340,
    width: innerW,
    height: 120,
    rotation: 0,
    opacity: 1,
    text: copy.p8Title,
    fontFamily: 'Bricolage Grotesque',
    fontSize: 88,
    fontStyle: 'bold',
    fill: '#f5f6f4',
    align: 'left',
    lineHeight: 1.02,
  })
  addText('back-cover', {
    x: pad,
    y: PAGE_H - pad - 200,
    width: innerW,
    height: 52,
    rotation: 0,
    opacity: 1,
    text: copy.p8Url,
    fontFamily: 'IBM Plex Mono',
    fontSize: 38,
    fontStyle: 'normal',
    fill: '#ff9468',
    align: 'left',
    lineHeight: 1.2,
  })
  addText('back-cover', {
    x: pad,
    y: PAGE_H - pad - 124,
    width: innerW,
    height: 110,
    rotation: 0,
    opacity: 1,
    text: copy.p8Body,
    fontFamily: 'Instrument Sans',
    fontSize: 36,
    fontStyle: 'normal',
    fill: '#b4bab6',
    align: 'left',
    lineHeight: 1.4,
  })

  return { pages, pageStyles }
}

// Builds a real 8-page ZineState for "Número 0 · La hoja de la casa" so clicking
// "Print this sheet" on Home exports a genuine printable landscape A4 PDF with
// 180° top-row imposition and cut/fold guides via `exportZinePdf`.
export function createHouseZineState(copy: HouseZineCopy): ZineState {
  const { pages, pageStyles } = createHouseZineDrafts(copy)
  const elements: Record<string, ZineElement> = {}
  const pageElementIds = {} as Record<PageId, string[]>
  let counter = 0

  for (const pageId of PAGE_IDS) {
    pageElementIds[pageId] = []
    for (const draft of pages[pageId]) {
      const id = `house-${draft.type}-${++counter}`
      elements[id] = { ...draft, id, pageId } as ZineElement
      pageElementIds[pageId].push(id)
    }
  }

  return {
    selectedPageId: 'front-cover',
    selectedElementId: null,
    elements,
    pageElementIds,
    pageStyles,
    previewGuides: true,
    exportGuides: true,
    exportSafeMargins: false,
  }
}
