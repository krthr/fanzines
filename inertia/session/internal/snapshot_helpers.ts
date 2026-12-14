import {
  DEFAULT_PAGE_STYLE,
  PAGE_IDS,
  getElementImageSrc,
  isFillableShapeElement,
  type PageId,
  type PageStyle,
  type ZineDocumentMeta,
  type ZineElement,
  type ZineSnapshot,
  type ZineState,
} from '../../types/zine.js'

export function cloneElement(element: ZineElement): ZineElement {
  if (isFillableShapeElement(element) && element.fillImage) {
    return { ...element, fillImage: { ...element.fillImage } }
  }
  return { ...element }
}

export function cloneElements(elements: Record<string, ZineElement>): Record<string, ZineElement> {
  return Object.fromEntries(
    Object.entries(elements).map(([id, element]) => [id, cloneElement(element)])
  ) as Record<string, ZineElement>
}

export function clonePageElementIds(
  pageElementIds: Record<PageId, string[]>
): Record<PageId, string[]> {
  return PAGE_IDS.reduce(
    (acc, pageId) => {
      acc[pageId] = [...(pageElementIds[pageId] ?? [])]
      return acc
    },
    {} as Record<PageId, string[]>
  )
}

export function clonePageStyles(pageStyles: Record<PageId, PageStyle>): Record<PageId, PageStyle> {
  return PAGE_IDS.reduce(
    (acc, pageId) => {
      acc[pageId] = { ...(pageStyles[pageId] ?? DEFAULT_PAGE_STYLE) }
      return acc
    },
    {} as Record<PageId, PageStyle>
  )
}

export function cloneDocumentMeta(meta?: ZineDocumentMeta): ZineDocumentMeta {
  return {
    title: meta?.title ?? '',
    createdAt: meta?.createdAt ?? null,
  }
}

export function createInitialPageElementIds(): Record<PageId, string[]> {
  return PAGE_IDS.reduce(
    (acc, pageId) => {
      acc[pageId] = []
      return acc
    },
    {} as Record<PageId, string[]>
  )
}

export function createInitialPageStyles(): Record<PageId, PageStyle> {
  return PAGE_IDS.reduce(
    (acc, pageId) => {
      acc[pageId] = { ...DEFAULT_PAGE_STYLE }
      return acc
    },
    {} as Record<PageId, PageStyle>
  )
}

export function createInitialDocumentMeta(): ZineDocumentMeta {
  return {
    title: '',
    createdAt: null,
  }
}

export function createInitialZineState(): ZineState {
  return {
    selectedPageId: 'front-cover',
    selectedElementId: null,
    elements: {},
    pageElementIds: createInitialPageElementIds(),
    pageStyles: createInitialPageStyles(),
    previewGuides: true,
    exportGuides: true,
    exportSafeMargins: true,
    documentMeta: createInitialDocumentMeta(),
  }
}

export function captureZineSnapshot(state: ZineState): ZineSnapshot {
  return {
    elements: cloneElements(state.elements),
    pageElementIds: clonePageElementIds(state.pageElementIds),
    pageStyles: clonePageStyles(state.pageStyles),
    selectedPageId: state.selectedPageId,
    exportGuides: state.exportGuides,
    exportSafeMargins: state.exportSafeMargins,
    documentMeta: cloneDocumentMeta(state.documentMeta),
  }
}

export function cloneZineSnapshot(snapshot: ZineSnapshot): ZineSnapshot {
  return {
    elements: cloneElements(snapshot.elements),
    pageElementIds: clonePageElementIds(snapshot.pageElementIds),
    pageStyles: clonePageStyles(snapshot.pageStyles),
    selectedPageId: snapshot.selectedPageId,
    exportGuides: snapshot.exportGuides,
    exportSafeMargins: snapshot.exportSafeMargins,
    documentMeta: cloneDocumentMeta(snapshot.documentMeta),
  }
}

export function collectImageSrcs(elements: Record<string, ZineElement>): Set<string> {
  const srcs = new Set<string>()
  for (const element of Object.values(elements)) {
    const src = getElementImageSrc(element)
    if (src) srcs.add(src)
  }
  return srcs
}

export function computeCoverSignature(
  elements: Record<string, ZineElement>,
  pageElementIds: Record<PageId, string[]>,
  pageStyles: Record<PageId, PageStyle>
): string {
  const coverIds = pageElementIds['front-cover'] ?? []
  const coverElements = coverIds.map((id) => elements[id]).filter(Boolean)
  return JSON.stringify({
    style: pageStyles['front-cover'],
    elements: coverElements,
  })
}

export function computeDocumentSignature(
  state: Pick<
    ZineState,
    | 'documentMeta'
    | 'exportGuides'
    | 'exportSafeMargins'
    | 'pageStyles'
    | 'pageElementIds'
    | 'elements'
  >
): string {
  return JSON.stringify({
    title: state.documentMeta?.title ?? '',
    exportGuides: state.exportGuides,
    exportSafeMargins: state.exportSafeMargins,
    pageStyles: state.pageStyles,
    pageElementIds: state.pageElementIds,
    elements: state.elements,
  })
}

export function serializeCanvasState(
  state: Pick<ZineSnapshot, 'elements' | 'pageElementIds' | 'pageStyles'>
): string {
  return JSON.stringify([state.elements, state.pageElementIds, state.pageStyles])
}

export function hasNonDefaultPageStyles(pageStyles: Record<PageId, PageStyle>): boolean {
  return PAGE_IDS.some((pageId) => {
    const style = pageStyles[pageId]
    return (
      style.backgroundColor !== DEFAULT_PAGE_STYLE.backgroundColor ||
      style.texture !== DEFAULT_PAGE_STYLE.texture
    )
  })
}
