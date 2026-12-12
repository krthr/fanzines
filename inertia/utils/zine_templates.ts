import {
  DEFAULT_PAGE_STYLE,
  PAGE_IDS,
  type PageId,
  type PageStyle,
  type RectElement,
  type TextElement,
  type ZineElement,
  type ZineState,
} from '../types/zine.js'
import type { PageLayoutId } from './page_layouts.js'
import { DEFAULT_TEXT_FONT } from './zine_fonts.js'
import { PAGE_H, PAGE_W, SAFE_MARGIN } from './zine_layout.js'

export type ZineTemplate = {
  id: string
  pageStyle: PageStyle
  pageStyles?: Partial<Record<PageId, PageStyle>>
  pages: Record<PageId, PageLayoutId>
}

export const ZINE_TEMPLATES = [
  {
    id: 'photo-zine',
    pageStyle: { backgroundColor: '#ffffff', texture: 'paper-grain' },
    pageStyles: {
      'back-cover': { backgroundColor: '#1d3f36', texture: 'paper-grain' },
    },
    pages: {
      'front-cover': 'cover-photo',
      'p1': 'photo-caption',
      'p2': 'photo-pair',
      'p3': 'photo-circle',
      'p4': 'pull-quote',
      'p5': 'photo-pair',
      'p6': 'photo-caption',
      'back-cover': 'colophon-dark',
    },
  },
  {
    id: 'pocket-planner',
    pageStyle: { backgroundColor: '#ffffff', texture: 'none' },
    pageStyles: {
      'front-cover': { backgroundColor: '#f4f0e8', texture: 'paper-grain' },
    },
    pages: {
      'front-cover': 'cover-planner',
      'p1': 'daily-schedule',
      'p2': 'priorities-notes',
      'p3': 'checklist',
      'p4': 'lined',
      'p5': 'dot-grid',
      'p6': 'checklist',
      'back-cover': 'tomorrow-back',
    },
  },
  {
    id: 'kids-zine',
    pageStyle: { backgroundColor: '#f4f0e8', texture: 'paper-grain' },
    pages: {
      'front-cover': 'cover-framed',
      'p1': 'story-page',
      'p2': 'story-page',
      'p3': 'story-page',
      'p4': 'story-page',
      'p5': 'story-page',
      'p6': 'story-page',
      'back-cover': 'story-back',
    },
  },
  {
    id: 'mini-comic',
    pageStyle: { backgroundColor: '#ebe5d8', texture: 'newsprint' },
    pages: {
      'front-cover': 'cover-comic',
      'p1': 'comic-4-panel',
      'p2': 'comic-3-strip',
      'p3': 'comic-6-panel',
      'p4': 'comic-4-panel',
      'p5': 'comic-3-strip',
      'p6': 'comic-4-panel',
      'back-cover': 'colophon',
    },
  },
  {
    id: 'poetry-essay',
    pageStyle: { backgroundColor: '#f4f0e8', texture: 'paper-grain' },
    pages: {
      'front-cover': 'cover-poetry',
      'p1': 'poem-page',
      'p2': 'title-body',
      'p3': 'pull-quote',
      'p4': 'poem-page',
      'p5': 'two-part',
      'p6': 'poem-page',
      'back-cover': 'colophon',
    },
  },
  {
    id: 'collage-punk',
    pageStyle: { backgroundColor: '#dfcfb8', texture: 'kraft' },
    pages: {
      'front-cover': 'cover-punk',
      'p1': 'collage-mix',
      'p2': 'two-part',
      'p3': 'collage-mix',
      'p4': 'pull-quote',
      'p5': 'collage-mix',
      'p6': 'dot-grid',
      'back-cover': 'colophon',
    },
  },
  {
    id: 'recipe-zine',
    pageStyle: { backgroundColor: '#f4f0e8', texture: 'paper-grain' },
    pageStyles: {
      'front-cover': { backgroundColor: '#d25a36', texture: 'paper-grain' },
      'p5': { backgroundColor: '#d25a36', texture: 'paper-grain' },
      'back-cover': { backgroundColor: '#1d3f36', texture: 'paper-grain' },
    },
    pages: {
      'front-cover': 'cover-recipe',
      'p1': 'recipe-photo',
      'p2': 'recipe-card',
      'p3': 'recipe-photo',
      'p4': 'recipe-card',
      'p5': 'step-list',
      'p6': 'lined',
      'back-cover': 'colophon-dark',
    },
  },
  {
    id: 'manifesto',
    pageStyle: { backgroundColor: '#ffffff', texture: 'newsprint' },
    pageStyles: {
      'front-cover': { backgroundColor: '#141210', texture: 'newsprint' },
      'p3': { backgroundColor: '#141210', texture: 'newsprint' },
      'back-cover': { backgroundColor: '#1d3f36', texture: 'newsprint' },
    },
    pages: {
      'front-cover': 'cover-manifesto',
      'p1': 'numbered-point',
      'p2': 'photo-circle',
      'p3': 'statement-dark',
      'p4': 'numbered-point',
      'p5': 'two-part',
      'p6': 'pull-quote',
      'back-cover': 'colophon-dark',
    },
  },
  {
    id: 'field-notebook',
    pageStyle: { backgroundColor: '#f4f0e8', texture: 'paper-grain' },
    pageStyles: {
      'back-cover': { backgroundColor: '#1d3f36', texture: 'paper-grain' },
    },
    pages: {
      'front-cover': 'cover-herbarium',
      'p1': 'specimen-plate',
      'p2': 'field-spread',
      'p3': 'specimen-plate',
      'p4': 'title-body',
      'p5': 'field-spread',
      'p6': 'dot-grid',
      'back-cover': 'colophon-dark',
    },
  },
] as const satisfies readonly ZineTemplate[]

export type ZineTemplateId = (typeof ZINE_TEMPLATES)[number]['id']

export function getZineTemplate(id: string): (typeof ZINE_TEMPLATES)[number] | undefined {
  return ZINE_TEMPLATES.find((template) => template.id === id)
}

export function getTemplatePageStyles(template: ZineTemplate): Record<PageId, PageStyle> {
  return PAGE_IDS.reduce(
    (acc, pageId) => {
      acc[pageId] = { ...(template.pageStyles?.[pageId] ?? template.pageStyle) }
      return acc
    },
    {} as Record<PageId, PageStyle>
  )
}

export type BlankTemplateOptions = {
  labels: Record<PageId, string>
  topHint: string
}

// Builds a printable blank 8-panel A4 folding guide state that passes straight
// into `exportZinePdf` so imposition, 180° top-row rotation, safe margins, and
// cut/fold guides stay guaranteed in sync with the editor.
export function createBlankTemplateState(options: BlankTemplateOptions): ZineState {
  const elements: Record<string, ZineElement> = {}
  const pageElementIds = {} as Record<PageId, string[]>
  const pageStyles = {} as Record<PageId, PageStyle>

  const innerWidth = PAGE_W - SAFE_MARGIN * 2
  const innerHeight = PAGE_H - SAFE_MARGIN * 2

  for (const pageId of PAGE_IDS) {
    const frameId = `blank-frame-${pageId}`
    const hintId = `blank-hint-${pageId}`
    const labelId = `blank-label-${pageId}`

    const frame: RectElement = {
      id: frameId,
      type: 'rect',
      pageId,
      x: SAFE_MARGIN,
      y: SAFE_MARGIN,
      width: innerWidth,
      height: innerHeight,
      rotation: 0,
      opacity: 1,
      fill: 'transparent',
      stroke: '#d6d0c4',
      strokeWidth: 4,
    }

    const hint: TextElement = {
      id: hintId,
      type: 'text',
      pageId,
      text: options.topHint,
      x: SAFE_MARGIN,
      y: SAFE_MARGIN + 32,
      width: innerWidth,
      height: 60,
      rotation: 0,
      opacity: 1,
      fontFamily: DEFAULT_TEXT_FONT,
      fontSize: 34,
      fontStyle: 'normal',
      fill: '#9a9388',
      align: 'center',
      lineHeight: 1.2,
    }

    const label: TextElement = {
      id: labelId,
      type: 'text',
      pageId,
      text: options.labels[pageId],
      x: SAFE_MARGIN,
      y: Math.round(PAGE_H / 2 - 44),
      width: innerWidth,
      height: 110,
      rotation: 0,
      opacity: 1,
      fontFamily: DEFAULT_TEXT_FONT,
      fontSize: 64,
      fontStyle: 'bold',
      fill: '#8a8378',
      align: 'center',
      lineHeight: 1.2,
    }

    elements[frameId] = frame
    elements[hintId] = hint
    elements[labelId] = label
    pageElementIds[pageId] = [frameId, hintId, labelId]
    pageStyles[pageId] = { ...DEFAULT_PAGE_STYLE }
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
