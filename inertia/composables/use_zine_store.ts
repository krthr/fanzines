import { computed, ref } from 'vue'
import {
  DEFAULT_PAGE_STYLE,
  NO_PAINT,
  PAGE_IDS,
  TEXT_COLOR_OPTIONS,
  getElementImageSrc,
  isFillableShapeElement,
  type ImageBatchInsertResult,
  type ImageBatchSkippedFile,
  type ImageElement,
  type PageId,
  type PageStyle,
  type ShapeImageFill,
  type ShapeKind,
  type TextElement,
  type ZineDocumentMeta,
  type ZineElement,
  type ZineElementDraft,
  type ZineState,
} from '../types/zine.js'
import type { HydratedZineDocument } from '../types/fanzine_file.js'
import { decodeHeic, isHeicFile } from '../utils/heic.js'
import { DEFAULT_TEXT_FONT } from '../utils/zine_fonts.js'
import { isDarkBackgroundColor, isDefaultPageStyle } from '../utils/page_background.js'
import {
  clearCachedHtmlImages,
  forgetCachedHtmlImage,
  rewriteCachedImageUrls,
} from '../utils/zine_image_cache.js'
import { rewriteElementsImageSrcs } from '../utils/cloud_asset_urls.js'
import { PAGE_H, PAGE_W } from '../utils/zine_layout.js'
import { DEFAULT_STROKE_WIDTH, createShapeDraft, hasPaint } from '../utils/zine_shapes.js'

const MAX_WARN_SIZE = 8 * 1024 * 1024
const MAX_IMAGE_LONG_EDGE = 2400

export type ShapeImageFillResult =
  | { ok: true; largeFile: boolean }
  | { ok: false; reason: 'browser-only' | 'not-image' | 'load-error' | 'not-found' | 'superseded' }

export type ZineSnapshot = {
  elements: Record<string, ZineElement>
  pageElementIds: Record<PageId, string[]>
  pageStyles: Record<PageId, PageStyle>
  selectedPageId: PageId
  exportGuides: boolean
  exportSafeMargins: boolean
  documentMeta: ZineDocumentMeta
}

function cloneElement(element: ZineElement): ZineElement {
  if (isFillableShapeElement(element) && element.fillImage) {
    return { ...element, fillImage: { ...element.fillImage } }
  }

  return { ...element }
}

function instantiateElementDraft(draft: ZineElementDraft, pageId: PageId): ZineElement {
  return cloneElement({ ...draft, id: createId(), pageId } as ZineElement)
}

function cloneElements(elements: Record<string, ZineElement>): Record<string, ZineElement> {
  return Object.fromEntries(
    Object.entries(elements).map(([id, element]) => [id, cloneElement(element)])
  ) as Record<string, ZineElement>
}

function clonePageElementIds(pageElementIds: Record<PageId, string[]>): Record<PageId, string[]> {
  return PAGE_IDS.reduce(
    (acc, pageId) => {
      acc[pageId] = [...(pageElementIds[pageId] ?? [])]
      return acc
    },
    {} as Record<PageId, string[]>
  )
}

function clonePageStyles(pageStyles: Record<PageId, PageStyle>): Record<PageId, PageStyle> {
  return PAGE_IDS.reduce(
    (acc, pageId) => {
      acc[pageId] = { ...(pageStyles[pageId] ?? DEFAULT_PAGE_STYLE) }
      return acc
    },
    {} as Record<PageId, PageStyle>
  )
}

function collectImageSrcs(elements: Record<string, ZineElement>): Set<string> {
  const srcs = new Set<string>()
  for (const element of Object.values(elements)) {
    const src = getElementImageSrc(element)
    if (src) srcs.add(src)
  }
  return srcs
}

function createId() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID()
  }

  return `zine-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function createInitialPageElementIds(): Record<PageId, string[]> {
  return PAGE_IDS.reduce(
    (acc, pageId) => {
      acc[pageId] = []
      return acc
    },
    {} as Record<PageId, string[]>
  )
}

function createInitialPageStyles(): Record<PageId, PageStyle> {
  return PAGE_IDS.reduce(
    (acc, pageId) => {
      acc[pageId] = { ...DEFAULT_PAGE_STYLE }
      return acc
    },
    {} as Record<PageId, PageStyle>
  )
}

function createInitialDocumentMeta(): ZineDocumentMeta {
  return {
    title: '',
    createdAt: null,
  }
}

function cloneDocumentMeta(meta?: ZineDocumentMeta): ZineDocumentMeta {
  return {
    title: meta?.title ?? '',
    createdAt: meta?.createdAt ?? null,
  }
}

function createInitialZineState(): ZineState {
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

const zineState = ref<ZineState>(createInitialZineState())
const shapeFillVersions = new Map<string, number>()
const sessionResetCallbacks = new Set<() => void>()
const imageSrcRewriteCallbacks = new Set<(transform: (src: string) => string) => void>()
let activeReplaceUndoCleanup: (() => void) | null = null

export function registerZineSessionReset(callback: () => void) {
  sessionResetCallbacks.add(callback)
}

export function registerImageSrcRewrite(callback: (transform: (src: string) => string) => void) {
  imageSrcRewriteCallbacks.add(callback)
  return () => {
    imageSrcRewriteCallbacks.delete(callback)
  }
}

export function setActiveReplaceUndoCleanup(cleanup: (() => void) | null) {
  if (activeReplaceUndoCleanup && activeReplaceUndoCleanup !== cleanup) {
    const previous = activeReplaceUndoCleanup
    activeReplaceUndoCleanup = null
    previous()
  }
  activeReplaceUndoCleanup = cleanup
}

export function clearActiveReplaceUndo() {
  if (!activeReplaceUndoCleanup) return
  const cleanup = activeReplaceUndoCleanup
  activeReplaceUndoCleanup = null
  cleanup()
}

function bumpShapeFillVersion(id: string) {
  const next = (shapeFillVersions.get(id) ?? 0) + 1
  shapeFillVersions.set(id, next)
  return next
}

// A deleted image can still be needed by a toolbar undo or redo. Defer only
// requested revocations so an import's own undo snapshot keeps its URLs too.
const retainedUrls = new Map<string, { count: number; pending: boolean }>()

export function retainSnapshotObjectUrls(snapshot: ZineSnapshot) {
  const urls = [...collectImageSrcs(snapshot.elements)].filter((src) => src.startsWith('blob:'))
  for (const src of urls) {
    const entry = retainedUrls.get(src) ?? { count: 0, pending: false }
    entry.count++
    retainedUrls.set(src, entry)
  }

  return () => {
    for (const src of urls) {
      const entry = retainedUrls.get(src)
      if (!entry || --entry.count > 0) continue
      retainedUrls.delete(src)
      if (entry.pending) revokeObjectUrl(src)
    }
  }
}

function revokeObjectUrl(src?: string | null) {
  if (typeof window === 'undefined' || !src?.startsWith('blob:')) return
  const retained = retainedUrls.get(src)
  if (retained) {
    retained.pending = true
    return
  }
  URL.revokeObjectURL(src)
}

function revokeIfObjectUrl(element?: ZineElement) {
  revokeObjectUrl(getElementImageSrc(element))
}

function hasPositiveDimensions(width: number, height: number) {
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
}

function loadImageFromObjectUrl(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()

    image.onload = () => {
      if (!hasPositiveDimensions(image.naturalWidth, image.naturalHeight)) {
        reject(new Error('The image has invalid dimensions.'))
        return
      }

      resolve(image)
    }
    image.onerror = () => reject(new Error('The image could not be loaded.'))
    image.src = src
  })
}

function createCanvasBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob)
        } else {
          reject(new Error('The image could not be downsampled.'))
        }
      },
      mimeType,
      quality
    )
  })
}

function isImageFile(file: File) {
  return file.type.startsWith('image/') || isHeicFile(file)
}

async function loadLocalImage(blob: Blob) {
  const src = URL.createObjectURL(blob)
  try {
    return { src, image: await loadImageFromObjectUrl(src) }
  } catch (error) {
    URL.revokeObjectURL(src)
    throw error
  }
}

async function prepareImageFile(file: File) {
  const heic = isHeicFile(file)
  const original = await loadLocalImage(file).catch((error) => {
    if (!heic) throw error
    return null
  })
  const image = original?.image ?? (await decodeHeic(file))
  let canvas: HTMLCanvasElement | null = null
  try {
    const width = 'naturalWidth' in image ? image.naturalWidth : image.width
    const height = 'naturalHeight' in image ? image.naturalHeight : image.height
    if (!hasPositiveDimensions(width, height)) {
      throw new Error('The image has invalid dimensions.')
    }

    const scale = Math.min(1, MAX_IMAGE_LONG_EDGE / Math.max(width, height))

    if (original && !heic && scale === 1) {
      // The selected file may move or the picker's permission may expire before export.
      const copy = new Blob([await file.arrayBuffer()], { type: file.type })
      return { src: URL.createObjectURL(copy), image: original.image }
    }

    canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not prepare image')

    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    // Even small, natively decoded HEICs need a portable source for drafts and exports.
    const jpeg = heic || file.type === 'image/jpeg'
    const blob = await createCanvasBlob(
      canvas,
      jpeg ? 'image/jpeg' : 'image/png',
      jpeg ? 0.9 : undefined
    )
    return await loadLocalImage(blob)
  } finally {
    if (original) URL.revokeObjectURL(original.src)
    if ('close' in image && typeof image.close === 'function') image.close()
    if (canvas) canvas.width = canvas.height = 0
  }
}

function createSkippedFile(
  file: File,
  reason: ImageBatchSkippedFile['reason']
): ImageBatchSkippedFile {
  return {
    fileName: file.name,
    reason,
  }
}

function isEmptyTextElement(element: ZineElement | undefined): element is TextElement {
  return element?.type === 'text' && element.text.trim().length === 0
}

export function useZineStore() {
  const state = zineState

  const selectedElement = computed(() => {
    const id = state.value.selectedElementId
    return id ? (state.value.elements[id] ?? null) : null
  })

  const currentPageElements = computed(() => {
    const ids = state.value.pageElementIds[state.value.selectedPageId] ?? []
    return ids
      .map((id) => state.value.elements[id])
      .filter((element): element is ZineElement => Boolean(element))
  })

  const currentPageStyle = computed(() => state.value.pageStyles[state.value.selectedPageId])

  const elementCount = computed(() => Object.keys(state.value.elements).length)

  const hasContent = computed(
    () =>
      elementCount.value > 0 ||
      PAGE_IDS.some((pageId) => !isDefaultPageStyle(state.value.pageStyles[pageId]))
  )

  const hasDraft = computed(
    () =>
      hasContent.value ||
      Boolean(state.value.documentMeta?.title) ||
      !state.value.exportGuides ||
      !state.value.exportSafeMargins
  )

  // An imported text box can be editable without leaving a mark on the page.
  function pageHasContent(pageId: PageId) {
    if (!isDefaultPageStyle(state.value.pageStyles[pageId])) return true
    return state.value.pageElementIds[pageId].some((id) => {
      const element = state.value.elements[id]
      return element && !isEmptyTextElement(element)
    })
  }

  function deleteSelectedEmptyTextElement() {
    const selectedId = state.value.selectedElementId
    const element = selectedId ? state.value.elements[selectedId] : undefined

    if (selectedId && isEmptyTextElement(element)) {
      deleteElement(selectedId)
    }
  }

  function selectPage(pageId: PageId) {
    deleteSelectedEmptyTextElement()
    state.value.selectedPageId = pageId
    state.value.selectedElementId = null
  }

  function selectElement(id: string | null) {
    if (id !== state.value.selectedElementId) {
      deleteSelectedEmptyTextElement()
    }

    state.value.selectedElementId = id
  }

  function insertElement(element: ZineElement) {
    deleteSelectedEmptyTextElement()
    state.value.elements[element.id] = element
    state.value.pageElementIds[element.pageId].push(element.id)
    state.value.selectedElementId = element.id
  }

  async function addImageElement(
    file: File,
    pageId: PageId = state.value.selectedPageId
  ): Promise<boolean> {
    if (typeof window === 'undefined') {
      return false
    }

    if (!isImageFile(file)) {
      return false
    }

    try {
      const target = state.value.elements
      const { src, image } = await prepareImageFile(file)
      if (target !== state.value.elements) {
        revokeObjectUrl(src)
        return false
      }
      const margin = PAGE_W * 0.1
      const maxW = PAGE_W - margin * 2
      const maxH = PAGE_H - margin * 2
      const scale = Math.min(maxW / image.naturalWidth, maxH / image.naturalHeight, 1)
      const width = image.naturalWidth * scale
      const height = image.naturalHeight * scale

      const element: ImageElement = {
        id: createId(),
        type: 'image',
        pageId,
        src,
        fileName: file.name,
        naturalWidth: image.naturalWidth,
        naturalHeight: image.naturalHeight,
        x: (PAGE_W - width) / 2,
        y: (PAGE_H - height) / 2,
        width,
        height,
        rotation: 0,
        opacity: 1,
      }

      insertElement(element)

      return true
    } catch {
      return false
    }
  }

  async function addImageElements(
    files: File[],
    startPageId?: PageId
  ): Promise<ImageBatchInsertResult> {
    const result: ImageBatchInsertResult = {
      importedCount: 0,
      skippedFiles: [],
      largeFileCount: 0,
      overflowCount: 0,
    }

    const effectiveStartPageId =
      startPageId && PAGE_IDS.includes(startPageId) ? startPageId : state.value.selectedPageId
    const startIndex = PAGE_IDS.indexOf(effectiveStartPageId)
    const targetPageIds = PAGE_IDS.slice(Math.max(startIndex, 0))
    let targetPageIndex = 0
    let lastInsertedPageId: PageId | null = null

    const target = state.value.elements
    for (const file of files) {
      const pageId = targetPageIds[targetPageIndex]

      if (!pageId) {
        result.overflowCount += 1
        result.skippedFiles.push(createSkippedFile(file, 'no-page'))
        continue
      }

      const inserted = await addImageElement(file, pageId)
      if (target !== state.value.elements) return result

      if (!inserted) {
        const reason: ImageBatchSkippedFile['reason'] =
          typeof window === 'undefined'
            ? 'browser-only'
            : isImageFile(file)
              ? 'load-error'
              : 'not-image'

        result.skippedFiles.push(createSkippedFile(file, reason))
        continue
      }

      result.importedCount += 1
      targetPageIndex += 1
      lastInsertedPageId = pageId

      if (file.size > MAX_WARN_SIZE) {
        result.largeFileCount += 1
      }
    }

    if (lastInsertedPageId) {
      state.value.selectedPageId = lastInsertedPageId
    }

    return result
  }

  function defaultInkForPage(pageId: PageId) {
    return isDarkBackgroundColor(state.value.pageStyles[pageId].backgroundColor)
      ? TEXT_COLOR_OPTIONS[1]
      : TEXT_COLOR_OPTIONS[0]
  }

  // The caller passes the placeholder text, in the language of the editor.
  function addTextElement(text: string) {
    const pageId = state.value.selectedPageId
    const element: TextElement = {
      id: createId(),
      type: 'text',
      pageId,
      text,
      x: PAGE_W * 0.15,
      y: PAGE_H * 0.16,
      width: PAGE_W * 0.7,
      height: 180,
      rotation: 0,
      opacity: 1,
      fontFamily: DEFAULT_TEXT_FONT,
      fontSize: 64,
      fontStyle: 'normal',
      fill: defaultInkForPage(pageId),
      align: 'left',
      lineHeight: 1.2,
    }

    insertElement(element)
    return element.id
  }

  function addShapeElement(kind: ShapeKind) {
    const pageId = state.value.selectedPageId
    const element = {
      ...createShapeDraft(kind, defaultInkForPage(pageId)),
      id: createId(),
      pageId,
    } as ZineElement

    insertElement(element)
    return element.id
  }

  // Appends the drafts on top of what the page already has, in order, and opens that
  // page with nothing selected. Returns the new ids, so the caller can take them back.
  function addElementDrafts(pageId: PageId, drafts: ZineElementDraft[]) {
    deleteSelectedEmptyTextElement()

    const ids = drafts.map((draft) => {
      const element = instantiateElementDraft(draft, pageId)
      state.value.elements[element.id] = element
      state.value.pageElementIds[pageId].push(element.id)
      return element.id
    })

    state.value.selectedPageId = pageId
    state.value.selectedElementId = null

    return ids
  }

  function releaseUnusedImageSrc(src: string | null, excludeId?: string) {
    if (!src) return

    const stillUsed = Object.values(state.value.elements).some(
      (element) => element.id !== excludeId && getElementImageSrc(element) === src
    )
    if (stillUsed) return

    forgetCachedHtmlImage(src)
    revokeObjectUrl(src)
  }

  async function setShapeImageFill(id: string, file: File): Promise<ShapeImageFillResult> {
    if (typeof window === 'undefined') {
      return { ok: false, reason: 'browser-only' }
    }

    if (!isImageFile(file)) {
      return { ok: false, reason: 'not-image' }
    }

    const existing = state.value.elements[id]
    if (!existing || !isFillableShapeElement(existing)) {
      return { ok: false, reason: 'not-found' }
    }

    const version = bumpShapeFillVersion(id)

    try {
      const { src, image } = await prepareImageFile(file)
      if (shapeFillVersions.get(id) !== version) {
        revokeObjectUrl(src)
        return { ok: false, reason: 'superseded' }
      }

      const current = state.value.elements[id]
      if (!current || !isFillableShapeElement(current)) {
        revokeObjectUrl(src)
        return { ok: false, reason: 'not-found' }
      }

      const previousSrc = current.fillImage?.src ?? null
      const nextFillImage: ShapeImageFill = {
        src,
        fileName: file.name,
        naturalWidth: image.naturalWidth,
        naturalHeight: image.naturalHeight,
        filter: current.fillImage?.filter,
        risographColor: current.fillImage?.risographColor,
      }

      state.value.elements[id] = {
        ...current,
        fill: NO_PAINT,
        fillImage: nextFillImage,
      }

      if (state.value.selectedPageId === current.pageId) {
        selectElement(id)
      }

      if (previousSrc && previousSrc !== src) {
        releaseUnusedImageSrc(previousSrc, id)
      }

      return { ok: true, largeFile: file.size > MAX_WARN_SIZE }
    } catch {
      if (shapeFillVersions.get(id) !== version) {
        return { ok: false, reason: 'superseded' }
      }
      return { ok: false, reason: 'load-error' }
    }
  }

  function setShapeColorFill(id: string, fill: string) {
    const current = state.value.elements[id]
    if (!current || !isFillableShapeElement(current)) return

    bumpShapeFillVersion(id)

    const previousSrc = current.fillImage?.src ?? null
    state.value.elements[id] = {
      ...current,
      fill,
      fillImage: undefined,
    }

    releaseUnusedImageSrc(previousSrc, id)
  }

  function clearShapeImageFill(id: string) {
    const current = state.value.elements[id]
    if (!current || !isFillableShapeElement(current) || !current.fillImage) return

    bumpShapeFillVersion(id)

    const previousSrc = current.fillImage.src
    const restoreBorder = !hasPaint(current.stroke)

    state.value.elements[id] = {
      ...current,
      fill: NO_PAINT,
      fillImage: undefined,
      stroke: restoreBorder ? defaultInkForPage(current.pageId) : current.stroke,
      strokeWidth:
        restoreBorder && current.strokeWidth <= 0 ? DEFAULT_STROKE_WIDTH : current.strokeWidth,
    }

    releaseUnusedImageSrc(previousSrc, id)
  }

  function updateShapeFillImage(
    id: string,
    patch: Partial<Pick<ShapeImageFill, 'filter' | 'risographColor'>>
  ) {
    const current = state.value.elements[id]
    if (!current || !isFillableShapeElement(current) || !current.fillImage) return

    state.value.elements[id] = {
      ...current,
      fillImage: {
        ...current.fillImage,
        ...patch,
      },
    }
  }

  function updateElement(id: string, patch: Partial<ZineElement>) {
    const current = state.value.elements[id]
    if (!current) return

    state.value.elements[id] = {
      ...current,
      ...patch,
    } as ZineElement
  }

  function rewriteImageSrcs(transform: (src: string) => string) {
    const replacedSrcs = rewriteElementsImageSrcs(state.value.elements, transform)
    rewriteCachedImageUrls(transform)
    for (const oldSrc of replacedSrcs) {
      const stillUsed = Object.values(state.value.elements).some(
        (element) => getElementImageSrc(element) === oldSrc
      )
      if (!stillUsed) {
        forgetCachedHtmlImage(oldSrc)
      }
    }
    for (const callback of imageSrcRewriteCallbacks) {
      callback(transform)
    }
  }

  function deleteElement(id: string) {
    const current = state.value.elements[id]
    if (!current) return

    shapeFillVersions.delete(id)
    const imageSrc = getElementImageSrc(current)
    delete state.value.elements[id]
    state.value.pageElementIds[current.pageId] = state.value.pageElementIds[current.pageId].filter(
      (item) => item !== id
    )
    releaseUnusedImageSrc(imageSrc)

    if (state.value.selectedElementId === id) {
      state.value.selectedElementId = null
    }
  }

  function deleteElements(ids: string[]) {
    ids.forEach(deleteElement)
  }

  function moveElementForward(id: string) {
    const element = state.value.elements[id]
    if (!element) return

    const ids = state.value.pageElementIds[element.pageId]
    const index = ids.indexOf(id)
    if (index === -1 || index === ids.length - 1) return

    ids.splice(index, 1)
    ids.splice(index + 1, 0, id)
  }

  function moveElementBackward(id: string) {
    const element = state.value.elements[id]
    if (!element) return

    const ids = state.value.pageElementIds[element.pageId]
    const index = ids.indexOf(id)
    if (index <= 0) return

    ids.splice(index, 1)
    ids.splice(index - 1, 0, id)
  }

  function setPageStyle(pageId: PageId, patch: Partial<PageStyle>) {
    state.value.pageStyles[pageId] = {
      ...state.value.pageStyles[pageId],
      ...patch,
    }
  }

  function applyPageStyleToAll(style: PageStyle) {
    for (const pageId of PAGE_IDS) {
      state.value.pageStyles[pageId] = { ...style }
    }
  }

  function captureSnapshot(): ZineSnapshot {
    return {
      elements: cloneElements(state.value.elements),
      pageElementIds: clonePageElementIds(state.value.pageElementIds),
      pageStyles: clonePageStyles(state.value.pageStyles),
      selectedPageId: state.value.selectedPageId,
      exportGuides: state.value.exportGuides,
      exportSafeMargins: state.value.exportSafeMargins,
      documentMeta: cloneDocumentMeta(state.value.documentMeta),
    }
  }

  function loadDocument(
    document: HydratedZineDocument,
    options: { preserveObjectUrls?: boolean } = {}
  ) {
    shapeFillVersions.clear()

    if (!options.preserveObjectUrls) {
      Object.values(state.value.elements).forEach(revokeIfObjectUrl)
      clearCachedHtmlImages()
    }

    state.value.elements = cloneElements(document.elements)
    state.value.pageElementIds = clonePageElementIds(document.pageElementIds)
    state.value.pageStyles = clonePageStyles(document.pageStyles)
    state.value.exportGuides = document.exportGuides
    state.value.exportSafeMargins = document.exportSafeMargins
    state.value.documentMeta = cloneDocumentMeta(document.documentMeta)
    state.value.selectedPageId = 'front-cover'
    state.value.selectedElementId = null
  }

  function replaceZine(
    pages: Partial<Record<PageId, ZineElementDraft[]>>,
    pageStyles?: Partial<Record<PageId, PageStyle>>,
    options: { preserveObjectUrls?: boolean } = {}
  ): string[] {
    shapeFillVersions.clear()

    if (!options.preserveObjectUrls) {
      Object.values(state.value.elements).forEach(revokeIfObjectUrl)
      clearCachedHtmlImages()
    }

    const nextElements: Record<string, ZineElement> = {}
    const nextPageElementIds = createInitialPageElementIds()
    const nextPageStyles = createInitialPageStyles()
    const createdIds: string[] = []

    for (const pageId of PAGE_IDS) {
      const style = pageStyles?.[pageId]
      if (style) {
        nextPageStyles[pageId] = { ...style }
      }

      for (const draft of pages[pageId] ?? []) {
        const element = instantiateElementDraft(draft, pageId)
        nextElements[element.id] = element
        nextPageElementIds[pageId].push(element.id)
        createdIds.push(element.id)
      }
    }

    state.value.elements = nextElements
    state.value.pageElementIds = nextPageElementIds
    state.value.pageStyles = nextPageStyles
    state.value.documentMeta = createInitialDocumentMeta()
    state.value.selectedPageId = 'front-cover'
    state.value.selectedElementId = null

    return createdIds
  }

  function restoreSnapshot(snapshot: ZineSnapshot) {
    shapeFillVersions.clear()
    const keptSrcs = collectImageSrcs(snapshot.elements)
    for (const src of keptSrcs) {
      const retained = retainedUrls.get(src)
      if (retained) retained.pending = false
    }

    for (const element of Object.values(state.value.elements)) {
      const src = getElementImageSrc(element)
      if (!src || keptSrcs.has(src)) continue
      forgetCachedHtmlImage(src)
      revokeObjectUrl(src)
    }

    state.value.elements = cloneElements(snapshot.elements)
    state.value.pageElementIds = clonePageElementIds(snapshot.pageElementIds)
    state.value.pageStyles = clonePageStyles(snapshot.pageStyles)
    state.value.selectedPageId = snapshot.selectedPageId
    state.value.exportGuides = snapshot.exportGuides
    state.value.exportSafeMargins = snapshot.exportSafeMargins
    state.value.documentMeta = cloneDocumentMeta(snapshot.documentMeta)
    state.value.selectedElementId = null
  }

  function revokeSnapshotObjectUrls(snapshot: ZineSnapshot) {
    const activeSrcs = collectImageSrcs(state.value.elements)

    for (const element of Object.values(snapshot.elements)) {
      const src = getElementImageSrc(element)
      if (!src || activeSrcs.has(src)) continue
      forgetCachedHtmlImage(src)
      revokeObjectUrl(src)
    }
  }

  function resetZine() {
    clearActiveReplaceUndo()
    shapeFillVersions.clear()
    Object.values(state.value.elements).forEach(revokeIfObjectUrl)
    clearCachedHtmlImages()
    state.value = createInitialZineState()
  }

  function resetSession() {
    resetZine()
    for (const callback of sessionResetCallbacks) {
      callback()
    }
  }

  return {
    state,
    selectedElement,
    currentPageElements,
    currentPageStyle,
    elementCount,
    hasContent,
    hasDraft,
    pageHasContent,
    selectPage,
    selectElement,
    setPageStyle,
    applyPageStyleToAll,
    addImageElement,
    addImageElements,
    addTextElement,
    addShapeElement,
    setShapeImageFill,
    setShapeColorFill,
    clearShapeImageFill,
    updateShapeFillImage,
    addElementDrafts,
    updateElement,
    rewriteImageSrcs,
    deleteElement,
    deleteElements,
    moveElementForward,
    moveElementBackward,
    captureSnapshot,
    loadDocument,
    replaceZine,
    restoreSnapshot,
    revokeSnapshotObjectUrls,
    resetZine,
    resetSession,
  }
}
