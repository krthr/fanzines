import { PAGE_IDS, type PageId, type PageStyle } from '../types/zine.js'
import type { PageLayoutId } from './page_layouts.js'

export type ZineTemplate = {
  id: string
  pageStyle: PageStyle
  pageStyleOverrides?: Partial<Record<PageId, PageStyle>>
  pages: Record<PageId, PageLayoutId>
}

export const ZINE_TEMPLATES = [
  {
    id: 'photo-zine',
    pageStyle: { backgroundColor: '#ffffff', texture: 'paper-grain' },
    pages: {
      'front-cover': 'cover-photo',
      'p1': 'photo-caption',
      'p2': 'photo-pair',
      'p3': 'photo-caption',
      'p4': 'pull-quote',
      'p5': 'photo-pair',
      'p6': 'photo-caption',
      'back-cover': 'colophon',
    },
  },
  {
    id: 'pocket-planner',
    pageStyle: { backgroundColor: '#ffffff', texture: 'none' },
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
] as const satisfies readonly ZineTemplate[]

export type ZineTemplateId = (typeof ZINE_TEMPLATES)[number]['id']

export function getZineTemplate(id: string): (typeof ZINE_TEMPLATES)[number] | undefined {
  return ZINE_TEMPLATES.find((template) => template.id === id)
}

export function getTemplatePageStyles(template: ZineTemplate): Record<PageId, PageStyle> {
  return PAGE_IDS.reduce(
    (acc, pageId) => {
      acc[pageId] = { ...(template.pageStyleOverrides?.[pageId] ?? template.pageStyle) }
      return acc
    },
    {} as Record<PageId, PageStyle>
  )
}
