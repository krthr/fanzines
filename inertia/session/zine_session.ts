import type { Data } from '@generated/data'
import type { HydratedZineDocument, ZineDocumentV1 } from '../types/fanzine_file.js'
import {
  DEFAULT_PAGE_STYLE,
  PAGE_IDS,
  getElementImageSrc,
  type PageId,
  type PageStyle,
  type ZineDocumentMeta,
  type ZineElement,
  type ZineElementDraft,
  type ZineSnapshot,
  type ZineState,
} from '../types/zine.js'
import {
  rewriteCloudAssetUrl,
  rewriteElementsImageSrcs,
  rewriteSyncedAssetUrls,
} from '../utils/cloud_asset_urls.js'
import {
  buildZineDocumentFromState,
  getCanonicalAssetExtension,
  hydrateZineDocumentToState,
  sanitizeBasename,
} from '../utils/fanzine_format.js'
import {
  canAlignElementHorizontally,
  canAlignElementVertically,
  getAlignedElementX,
  getAlignedElementY,
  getPageFitBounds,
  type HorizontalAlignment,
  type VerticalAlignment,
} from '../utils/zine_layout.js'
import { BlobLedger } from './internal/blob_ledger.js'
import {
  HistoryEngine,
  type ReplaceUndoKind,
  type ReplaceUndoView,
} from './internal/history_engine.js'
import {
  captureZineSnapshot,
  cloneElement,
  cloneElements,
  clonePageElementIds,
  clonePageStyles,
  collectImageSrcs,
  computeCoverSignature,
  computeDocumentSignature,
  createInitialZineState,
  hasNonDefaultPageStyles,
} from './internal/snapshot_helpers.js'
import { noopAnalyticsAdapter, type AnalyticsPort } from './ports/analytics_port.js'
import {
  CloudRequestError,
  type CloudConflictInfo,
  type CloudQuotaKind,
  type CloudZinePort,
  type UploadedCloudAsset,
} from './ports/cloud_zine_port.js'
import {
  LocalDraftConflict,
  draftOwner,
  type DraftImages,
  type DraftStoragePort,
  type PendingDraftIntent,
} from './ports/draft_storage_port.js'
import type { HostNavigationPort, TimerHandle } from './ports/host_navigation_port.js'
import type { MediaPort } from './ports/media_port.js'

export type LocalDraftStatus = 'idle' | 'saving' | 'saved' | 'unavailable' | 'error' | 'conflict'
export type CloudSaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict'

export type CloudFailedSave = {
  quota: CloudQuotaKind | null
  canUpgrade: boolean
  asCopy: boolean
}

export type ActiveTextEdit = {
  id: string
  text: string
  height: number
  isDirty: boolean
}

export type ZineSessionPorts = {
  cloud: CloudZinePort
  storage: DraftStoragePort
  media: MediaPort
  host: HostNavigationPort
  analytics?: AnalyticsPort
}

export type ZineSessionConfig = {
  userId?: number
  locale: string
  isDefaultLocale: boolean
  autosaveDelayMs?: number
  maxHistorySteps?: number
}

export type ZineSessionMountOptions = {
  initialZine?: Data.Zine.Variants['forEditor']
  draftAction?: 'new' | null
  hasRequestedTemplate?: boolean
  source?: 'reader' | 'library' | 'pwa-file' | null
  editorSignIn?: boolean
}

export type ZineSessionMountResult = {
  origin: 'cloud' | 'local' | 'remix' | 'handoff' | 'reader' | 'blank'
  consumedIntent: PendingDraftIntent | null
  openShareModal: boolean
  confirmNewDraft: boolean
}

export type PublishInput = {
  title: string
  description: string
  authorName: string
  allowDownloadFanzine: boolean
  fallbackTitle: string
  ogBadgeText: string
}

export type PublishResult =
  | { ok: true; publication: Data.ZinePublication; wasLive: boolean }
  | { ok: false; reason: 'taken_down' | 'save_failed' | 'publish_failed'; message?: string }

export type UnpublishResult =
  | { ok: true; publication: Data.ZinePublication }
  | { ok: false; reason: 'not_cloud' | 'unpublish_failed' }

export type ZineSessionEvent =
  | { type: 'cloud_saved'; created: boolean; silent: boolean }
  | { type: 'handoff_failed' }
  | { type: 'remix_loaded' }
  | { type: 'canvas_edited'; before: ZineSnapshot | undefined; after: ZineSnapshot }

export type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly (infer U)[]
    ? readonly DeepReadonly<U>[]
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T

export type ZineSessionSnapshot = {
  readonly mounted: boolean
  readonly disposed: boolean
  readonly document: {
    readonly elements: DeepReadonly<Record<string, ZineElement>>
    readonly pageElementIds: DeepReadonly<Record<PageId, readonly string[]>>
    readonly pageStyles: DeepReadonly<Record<PageId, PageStyle>>
    readonly selectedPageId: PageId
    readonly selectedElementId: string | null
    readonly selectedElement: DeepReadonly<ZineElement> | null
    readonly currentPageElements: readonly DeepReadonly<ZineElement>[]
    readonly currentPageStyle: DeepReadonly<PageStyle>
    readonly previewGuides: boolean
    readonly exportGuides: boolean
    readonly exportSafeMargins: boolean
    readonly meta: DeepReadonly<ZineDocumentMeta>
    readonly elementCount: number
    readonly hasContent: boolean
    readonly hasDraft: boolean
  }
  readonly textEdit: DeepReadonly<ActiveTextEdit> | null
  readonly history: {
    readonly canUndo: boolean
    readonly canRedo: boolean
    readonly gestureActive: boolean
    readonly replaceUndo: ReplaceUndoView | null
  }
  readonly local: {
    readonly active: boolean
    readonly status: LocalDraftStatus
    readonly hasUnsavedChanges: boolean
  }
  readonly cloud: {
    readonly zineId: number | null
    readonly version: number
    readonly publication: DeepReadonly<Data.ZinePublication> | null
    readonly isCloudDraft: boolean
    readonly hasUnpublishedChanges: boolean
    readonly rawSaveStatus: CloudSaveStatus
    readonly saveStatus: CloudSaveStatus
    readonly failedSave: DeepReadonly<CloudFailedSave> | null
    readonly conflictInfo: DeepReadonly<CloudConflictInfo> | null
    readonly isSaving: boolean
    readonly isPublishing: boolean
    readonly isUnpublishing: boolean
    readonly isStartingHandoff: boolean
  }
  readonly hasUnsavedChanges: boolean
}

export interface ZineSession {
  readonly snapshot: ZineSessionSnapshot
  subscribe(listener: (snapshot: ZineSessionSnapshot) => void): () => void
  onEvent(listener: (event: ZineSessionEvent) => void): () => void
  mount(options?: ZineSessionMountOptions): Promise<ZineSessionMountResult>
  handleVisibilityHidden(): void
  dispose(): void
  withRetainedSnapshot<T>(fn: (snapshot: ZineSnapshot) => Promise<T> | T): Promise<T>
  readonly doc: {
    selectPage(pageId: PageId): void
    selectElement(id: string | null): void
    addElements(
      drafts: readonly ZineElementDraft[],
      options?: { pageId?: PageId; select?: 'first' | 'last' | 'none' }
    ): string[]
    updateElement(id: string, patch: Partial<ZineElement>): void
    adjustTextHeight(id: string, height: number): void
    deleteElement(id: string): void
    reorderElement(id: string, direction: 'forward' | 'backward'): void
    alignSelected(axis: 'horizontal', alignment: HorizontalAlignment): void
    alignSelected(axis: 'vertical', alignment: VerticalAlignment): void
    fitSelected(fit: 'cover' | 'contain'): void
    setPageStyle(pageId: PageId | 'all', patch: Partial<PageStyle>): void
    setMeta(patch: {
      title?: string
      previewGuides?: boolean
      exportGuides?: boolean
      exportSafeMargins?: boolean
    }): void
    replaceDocument(
      document: HydratedZineDocument,
      options?: { undoable?: { kind: ReplaceUndoKind; label: string } }
    ): void
    discardToBlank(options?: { undoLabel?: string }): boolean
    readonly textEdit: {
      begin(elementId: string): boolean
      update(text: string, height: number): void
      syncWithoutClosing(): void
      commit(): void
      cancel(): void
    }
  }
  readonly history: {
    undo(): boolean
    redo(): boolean
    beginGesture(): void
    endGesture(): void
    restoreReplaced(token?: string): boolean
    dismissReplaced(token?: string): void
  }
  readonly sync: {
    saveToCloud(options?: { silent?: boolean; forceNew?: boolean }): Promise<boolean>
    retryCloudSave(): Promise<boolean>
    retryLocalSave(): void
    hydrateCloudZine(zine: Data.Zine.Variants['forEditor']): void
    publish(input: PublishInput): Promise<PublishResult>
    unpublish(): Promise<UnpublishResult>
    prepareGuestHandoff(intent: 'save' | 'publish'): Promise<boolean>
    flushLocalWrites(): Promise<void>
  }
}

export function createZineSession(ports: ZineSessionPorts, config: ZineSessionConfig): ZineSession {
  const analytics = ports.analytics ?? noopAnalyticsAdapter
  const autosaveDelayMs = config.autosaveDelayMs ?? 2500
  const maxHistorySteps = config.maxHistorySteps ?? 30

  const userId = config.userId
  const owner = draftOwner(userId)
  let mounted = false
  let disposed = false

  let state: ZineState = createInitialZineState()
  let textEdit: ActiveTextEdit | null = null

  // Local draft state
  let localActive = false
  let localStatus: LocalDraftStatus = 'idle'
  let localDirty = false
  let localRevision = 0
  let localImages: DraftImages = new Map()
  let localQueued = false
  let localWriting: Promise<void> | undefined

  // Cloud state
  let cloudZineId: number | null = null
  let cloudVersion = 1
  let cloudPublication: Data.ZinePublication | null = null
  let rawSaveStatus: CloudSaveStatus = 'idle'
  let failedSave: CloudFailedSave | null = null
  let conflictInfo: CloudConflictInfo | null = null
  let isSaving = false
  let isPublishing = false
  let isUnpublishing = false
  let isStartingHandoff = false

  const syncedSrcToAsset = new Map<string, UploadedCloudAsset>()
  let uploadSession: string | undefined
  let lastSavedSignature = ''
  let lastSavedCoverSignature = ''
  let autosaveTimer: TimerHandle | null = null
  let activeSavePromise: Promise<boolean> | null = null
  let cloudContextVersion = 0
  let savingHandoff: { guestRevision?: number } | null = null

  const subscribers = new Set<(snapshot: ZineSessionSnapshot) => void>()
  const eventListeners = new Set<(event: ZineSessionEvent) => void>()

  const blobs = new BlobLedger(
    (url) => ports.media.revokeObjectUrl(url),
    (url) => collectImageSrcs(state.elements).has(url)
  )
  const history = new HistoryEngine(blobs, maxHistorySteps)
  history.reset(captureZineSnapshot(state))

  function hasContent(): boolean {
    return Object.keys(state.elements).length > 0 || hasNonDefaultPageStyles(state.pageStyles)
  }

  function hasDraft(): boolean {
    return hasContent() || Boolean(state.documentMeta?.title.trim())
  }

  function visibleSaveStatus(): CloudSaveStatus {
    if (rawSaveStatus === 'saved' && textEdit?.isDirty) return 'dirty'
    return rawSaveStatus
  }

  function computeSnapshot(): ZineSessionSnapshot {
    const selectedElement = state.selectedElementId
      ? (state.elements[state.selectedElementId] ?? null)
      : null
    const currentPageIds = state.pageElementIds[state.selectedPageId] ?? []
    const currentPageElements = currentPageIds
      .map((id) => state.elements[id])
      .filter((el): el is ZineElement => Boolean(el))
    const currentPageStyle = state.pageStyles[state.selectedPageId] ?? DEFAULT_PAGE_STYLE
    const isCloudDraft = cloudZineId !== null
    const saveStatus = visibleSaveStatus()
    const hasUnpublishedChanges = Boolean(
      cloudPublication?.isPubliclyReadable && cloudVersion > cloudPublication.publishedVersion
    )
    const hasUnsavedLocal = localActive && localDirty
    const hasUnbackedWork =
      !isCloudDraft && (failedSave !== null || (mounted && !localActive && hasDraft()))
    const hasUnsavedCloud =
      (isCloudDraft && saveStatus !== 'saved' && saveStatus !== 'idle') || hasUnbackedWork
    const hasUnsavedChanges =
      hasUnsavedLocal || hasUnsavedCloud || Boolean(textEdit?.isDirty) || isSaving

    return {
      mounted,
      disposed,
      document: {
        elements: state.elements,
        pageElementIds: state.pageElementIds,
        pageStyles: state.pageStyles,
        selectedPageId: state.selectedPageId,
        selectedElementId: state.selectedElementId,
        selectedElement,
        currentPageElements,
        currentPageStyle,
        previewGuides: state.previewGuides,
        exportGuides: state.exportGuides,
        exportSafeMargins: state.exportSafeMargins,
        meta: state.documentMeta ?? { title: '', createdAt: null },
        elementCount: Object.keys(state.elements).length,
        hasContent: hasContent(),
        hasDraft: hasDraft(),
      },
      textEdit: textEdit ? { ...textEdit } : null,
      history: {
        canUndo: history.canUndo && !isSaving,
        canRedo: history.canRedo,
        gestureActive: history.gestureActive,
        replaceUndo: history.replaceUndo,
      },
      local: {
        active: localActive,
        status: localStatus,
        hasUnsavedChanges: hasUnsavedLocal,
      },
      cloud: {
        zineId: cloudZineId,
        version: cloudVersion,
        publication: cloudPublication,
        isCloudDraft,
        hasUnpublishedChanges,
        rawSaveStatus,
        saveStatus,
        failedSave: failedSave ? { ...failedSave } : null,
        conflictInfo: conflictInfo ? { ...conflictInfo } : null,
        isSaving,
        isPublishing,
        isUnpublishing,
        isStartingHandoff,
      },
      hasUnsavedChanges,
    }
  }

  let currentSnapshot = computeSnapshot()

  function emitSnapshot() {
    currentSnapshot = computeSnapshot()
    for (const listener of subscribers) {
      listener(currentSnapshot)
    }
  }

  function emitEvent(event: ZineSessionEvent) {
    for (const listener of eventListeners) {
      listener(event)
    }
  }

  function clearAutosaveTimer() {
    if (autosaveTimer === null) return
    ports.host.clearTimeout(autosaveTimer)
    autosaveTimer = null
  }

  function resetCloudContext() {
    cloudContextVersion += 1
    savingHandoff = null
    isStartingHandoff = false
    clearAutosaveTimer()
    activeSavePromise = null
    isSaving = false
    isPublishing = false
    isUnpublishing = false
    cloudZineId = null
    cloudVersion = 1
    cloudPublication = null
    rawSaveStatus = 'idle'
    failedSave = null
    conflictInfo = null
    syncedSrcToAsset.clear()
    uploadSession = undefined
    lastSavedSignature = ''
    lastSavedCoverSignature = ''
  }

  function scheduleLocalSave() {
    if (disposed || !localActive || owner !== draftOwner(userId)) return
    localDirty = true
    if (localStatus === 'unavailable' || localStatus === 'conflict') return
    localStatus = 'saving'
    localQueued = true
    localWriting ??= drainLocalWrites().finally(() => {
      localWriting = undefined
    })
  }

  async function drainLocalWrites() {
    while (localQueued && localActive && !disposed) {
      localQueued = false
      const snapshot = hasDraft() ? captureZineSnapshot(state) : undefined
      if (textEdit && snapshot) {
        const target = snapshot.elements[textEdit.id]
        if (target?.type === 'text') {
          target.text = textEdit.text
          target.height = textEdit.height
        }
      }
      const release = snapshot ? blobs.retainSnapshot(snapshot) : undefined
      try {
        const nextImages = snapshot
          ? await ports.storage.collectImages(snapshot, localImages)
          : new Map()
        if (localQueued || !localActive || disposed) continue
        localRevision = await ports.storage.writeLocal(
          owner,
          localRevision,
          snapshot,
          nextImages === localImages ? undefined : nextImages
        )
        localImages = nextImages
        if (localQueued) continue
        localDirty = false
        localStatus = snapshot ? 'saved' : 'idle'
        emitSnapshot()
      } catch (error) {
        if (error instanceof LocalDraftConflict) {
          localStatus = 'conflict'
          emitSnapshot()
          return
        }
        if (!localQueued) {
          localStatus = 'error'
          emitSnapshot()
        }
      } finally {
        release?.()
      }
    }
  }

  async function promoteLocalToCloudIfSettled() {
    if (!localActive || cloudZineId === null) return
    if (visibleSaveStatus() !== 'saved') return

    localActive = false
    emitSnapshot()
    await localWriting
    if (!localRevision || localStatus === 'unavailable') return
    await ports.storage.writeLocal(owner, localRevision).catch(() => {})
  }

  function scheduleCloudAutosave() {
    if (disposed || cloudZineId === null) return
    if (isSaving || conflictInfo || failedSave) return

    clearAutosaveTimer()
    if (computeDocumentSignature(state) === lastSavedSignature) {
      rawSaveStatus = 'saved'
      return
    }

    rawSaveStatus = 'dirty'
    autosaveTimer = ports.host.setTimeout(() => {
      autosaveTimer = null
      void saveToCloud({ silent: true })
    }, autosaveDelayMs)
  }

  function notifyDocumentMutated(options: { recordCanvasHistory: boolean }) {
    if (options.recordCanvasHistory) {
      const snapshot = captureZineSnapshot(state)
      const selected = state.selectedElementId ? state.elements[state.selectedElementId] : null
      if (selected) snapshot.selectedPageId = selected.pageId
      const outcome = history.record(snapshot)
      if (outcome.recorded) {
        emitEvent({ type: 'canvas_edited', before: outcome.before, after: outcome.after! })
      }
    }
    scheduleLocalSave()
    scheduleCloudAutosave()
    emitSnapshot()
  }

  function flushPendingText(): boolean {
    if (!textEdit) return false
    const pending = textEdit
    textEdit = null

    const element = state.elements[pending.id]
    if (element?.type !== 'text') {
      emitSnapshot()
      return false
    }

    if (!pending.text.trim()) {
      deleteElementInternal(pending.id)
      notifyDocumentMutated({ recordCanvasHistory: true })
      return true
    }

    if (pending.text !== element.text || pending.height !== element.height) {
      state = {
        ...state,
        elements: {
          ...state.elements,
          [pending.id]: { ...element, text: pending.text, height: pending.height },
        },
      }
      notifyDocumentMutated({ recordCanvasHistory: true })
      return true
    }

    emitSnapshot()
    return false
  }

  function deleteElementInternal(id: string): boolean {
    const element = state.elements[id]
    if (!element) return false

    const nextElements = { ...state.elements }
    delete nextElements[id]
    const nextPageIds = {
      ...state.pageElementIds,
      [element.pageId]: state.pageElementIds[element.pageId].filter((itemId) => itemId !== id),
    }

    state = {
      ...state,
      elements: nextElements,
      pageElementIds: nextPageIds,
      selectedElementId: state.selectedElementId === id ? null : state.selectedElementId,
    }
    blobs.requestRevokeElement(element)
    return true
  }

  function applySnapshotToState(
    snapshot: ZineSnapshot,
    options?: { preserveMeta?: boolean; previewGuides?: boolean }
  ) {
    const previousElements = state.elements
    const nextElements = cloneElements(snapshot.elements)
    state = {
      selectedPageId: snapshot.selectedPageId,
      selectedElementId: null,
      elements: nextElements,
      pageElementIds: clonePageElementIds(snapshot.pageElementIds),
      pageStyles: clonePageStyles(snapshot.pageStyles),
      previewGuides: options?.previewGuides ?? state.previewGuides,
      exportGuides: options?.preserveMeta ? state.exportGuides : snapshot.exportGuides,
      exportSafeMargins: options?.preserveMeta
        ? state.exportSafeMargins
        : snapshot.exportSafeMargins,
      documentMeta: options?.preserveMeta ? state.documentMeta : { ...snapshot.documentMeta },
    }
    blobs.requestRevokeDropped(previousElements, nextElements)
  }

  function applyHydratedDocument(document: HydratedZineDocument) {
    const previousElements = state.elements
    const nextElements = cloneElements(document.elements)
    state = {
      selectedPageId: 'front-cover',
      selectedElementId: null,
      elements: nextElements,
      pageElementIds: clonePageElementIds(document.pageElementIds),
      pageStyles: clonePageStyles(document.pageStyles),
      previewGuides: state.previewGuides,
      exportGuides: document.exportGuides,
      exportSafeMargins: document.exportSafeMargins,
      documentMeta: {
        title: document.documentMeta?.title ?? '',
        createdAt: document.documentMeta?.createdAt ?? null,
      },
    }
    blobs.requestRevokeDropped(previousElements, nextElements)
  }

  function detachLocalCloudCreateIfNeeded() {
    if (cloudZineId !== null) return
    resetCloudContext()
    if (userId === undefined) void ports.storage.clearHandoff()
  }

  function hydrateCloudZine(zine: Data.Zine.Variants['forEditor']) {
    if (disposed) return
    textEdit = null
    cloudContextVersion += 1
    clearAutosaveTimer()
    activeSavePromise = null
    isSaving = false
    syncedSrcToAsset.clear()
    uploadSession = undefined
    history.dismissReplaced()

    const doc = zine.document as ZineDocumentV1
    const assetUrls = zine.assetUrls ?? {}
    for (const [assetId, url] of Object.entries(assetUrls)) {
      const record = doc.assets?.[assetId]
      syncedSrcToAsset.set(url, {
        sha256: assetId,
        mimeType: record?.mimeType ?? 'image/png',
        bytes: record?.bytes ?? 1,
        ...(record?.naturalWidth ? { naturalWidth: record.naturalWidth } : {}),
        ...(record?.naturalHeight ? { naturalHeight: record.naturalHeight } : {}),
      })
    }

    const hydrated = hydrateZineDocumentToState(doc, (assetId) => {
      const record = doc.assets?.[assetId]
      return {
        src: assetUrls[assetId] ?? '',
        naturalWidth: record?.naturalWidth,
        naturalHeight: record?.naturalHeight,
      }
    })

    applyHydratedDocument(hydrated)
    history.reset(captureZineSnapshot(state))
    ports.media.setSignedImageUrls(zine)
    void ports.media.ensureFontsLoaded(Object.values(state.elements))

    cloudZineId = zine.id
    cloudVersion = zine.version
    cloudPublication = zine.publication ?? null
    conflictInfo = null
    failedSave = null
    localActive = false
    lastSavedSignature = computeDocumentSignature(state)
    lastSavedCoverSignature = computeCoverSignature(
      state.elements,
      state.pageElementIds,
      state.pageStyles
    )
    rawSaveStatus = 'saved'
    emitSnapshot()
  }

  async function uploadAssetForSave(src: string): Promise<UploadedCloudAsset> {
    const cached = syncedSrcToAsset.get(src)
    if (cached) return cached

    const rawBytes = await ports.media.readAssetBytes(src)
    uploadSession ??= ports.host.randomUuid()
    const uploaded = await ports.cloud.uploadAsset({ bytes: rawBytes, uploadSession })
    syncedSrcToAsset.set(src, uploaded)
    return uploaded
  }

  async function buildCloudDocumentPayload(snapshot: ZineState): Promise<ZineDocumentV1> {
    const { document } = await buildZineDocumentFromState(
      snapshot,
      async (src, meta) => {
        const uploaded = await uploadAssetForSave(src)
        const ext = getCanonicalAssetExtension(uploaded.mimeType)
        const safeFileName = sanitizeBasename(meta.fileName)
        return {
          id: uploaded.sha256,
          path: `assets/${uploaded.sha256}.${ext}`,
          mimeType: uploaded.mimeType,
          bytes: uploaded.bytes,
          ...(uploaded.naturalWidth ? { naturalWidth: uploaded.naturalWidth } : {}),
          ...(uploaded.naturalHeight ? { naturalHeight: uploaded.naturalHeight } : {}),
          ...(safeFileName ? { fileName: safeFileName } : {}),
        }
      },
      { locale: config.locale }
    )
    return document
  }

  async function saveToCloud(
    options: { silent?: boolean; forceNew?: boolean } = {}
  ): Promise<boolean> {
    if (disposed) return false
    flushPendingText()

    const contextVersion = cloudContextVersion
    while (activeSavePromise) {
      const previousResult = await activeSavePromise
      if (disposed || contextVersion !== cloudContextVersion) return false
      if (!previousResult) return false
      if (!options.forceNew && computeDocumentSignature(state) === lastSavedSignature) {
        return true
      }
    }

    const asCopy = options.forceNew === true
    if (conflictInfo && !asCopy) return false

    clearAutosaveTimer()
    const mode = asCopy ? 'copy' : options.silent ? 'auto' : 'manual'
    if (!options.silent && !savingHandoff) {
      analytics.track('zine_cloud_save_requested', { mode })
    }

    const run = async (): Promise<boolean> => {
      isSaving = true
      rawSaveStatus = 'saving'
      failedSave = null
      emitSnapshot()

      let releaseImages: (() => void) | undefined
      try {
        const snapshot: ZineState = { ...state, ...captureZineSnapshot(state) }
        releaseImages = blobs.retainSnapshot(snapshot)
        let snapshotSig = computeDocumentSignature(snapshot)
        let coverSig = computeCoverSignature(
          snapshot.elements,
          snapshot.pageElementIds,
          snapshot.pageStyles
        )
        const creatingNew = asCopy || cloudZineId === null
        const targetZineId = cloudZineId
        const expectedVersion = cloudVersion
        const needsCover = creatingNew || coverSig !== lastSavedCoverSignature

        const doc = await buildCloudDocumentPayload(snapshot)
        if (disposed || contextVersion !== cloudContextVersion) return false

        const cover = needsCover ? await ports.media.renderCoverPreview(snapshot) : null
        if (disposed || contextVersion !== cloudContextVersion) return false

        const payload = {
          document: doc,
          title: doc.metadata.title,
          locale: doc.metadata.locale,
          uploadSession,
          cover,
        }

        let savedZine: Data.Zine.Variants['forSaveResult']
        if (creatingNew) {
          savedZine = await ports.cloud.createZine(payload)
        } else {
          const result = await ports.cloud.updateZine({
            ...payload,
            zineId: targetZineId!,
            expectedVersion,
          })
          if (disposed || contextVersion !== cloudContextVersion) return false
          if (result.kind === 'conflict') {
            conflictInfo = result.conflict
            rawSaveStatus = 'conflict'
            analytics.track('zine_cloud_save_failed', { mode, reason: 'conflict' })
            emitSnapshot()
            return false
          }
          savedZine = result.data
        }
        if (disposed || contextVersion !== cloudContextVersion) return false

        if (creatingNew || !options.silent) {
          analytics.track('zine_cloud_save_succeeded', {
            mode,
            created: creatingNew,
            handoff: Boolean(savingHandoff),
          })
        }

        const wasNew = creatingNew
        cloudZineId = savedZine.id
        cloudVersion = savedZine.version
        if (wasNew) {
          cloudPublication = null
          ports.host.replaceEditorUrl(savedZine.id, config.locale, config.isDefaultLocale)
        }

        // System-rewrite lane: update uploaded blob: and old draft asset URLs in place
        // across live elements, history snapshots, and syncedSrcToAsset with zero bogus undo steps.
        let rewroteSnapshotAssets = false
        const savedAssetIds = new Set(Object.keys(doc.assets))
        if (savedAssetIds.size > 0) {
          const rewriteUrl = (src: string) => {
            const uploaded = syncedSrcToAsset.get(src)
            if (uploaded && savedAssetIds.has(uploaded.sha256)) {
              return `/zines/${savedZine.id}/assets/${uploaded.sha256}`
            }
            return rewriteCloudAssetUrl(src, savedZine.id, savedAssetIds)
          }

          const liveElementsCopy = cloneElements(state.elements)
          const replacedInLive = rewriteElementsImageSrcs(liveElementsCopy, rewriteUrl)
          if (replacedInLive.size > 0) {
            state = { ...state, elements: liveElementsCopy }
            for (const oldSrc of replacedInLive) {
              blobs.requestRevoke(oldSrc)
            }
          }
          history.rewriteImageSrcs(rewriteUrl)
          const replacedInSnapshot = rewriteElementsImageSrcs(snapshot.elements, rewriteUrl)
          rewriteSyncedAssetUrls(syncedSrcToAsset, rewriteUrl)
          if (replacedInSnapshot.size > 0) {
            rewroteSnapshotAssets = true
            snapshotSig = computeDocumentSignature(snapshot)
            coverSig = computeCoverSignature(
              snapshot.elements,
              snapshot.pageElementIds,
              snapshot.pageStyles
            )
          }
        }

        if (savingHandoff) {
          const { guestRevision } = savingHandoff
          savingHandoff = null
          void ports.storage.clearHandoff()
          if (guestRevision) {
            void ports.storage.writeLocal('guest', guestRevision).catch(() => {})
          }
        }

        conflictInfo = null
        lastSavedSignature = snapshotSig
        if (needsCover || rewroteSnapshotAssets) {
          lastSavedCoverSignature = coverSig
        }

        const editedDuringSave = computeDocumentSignature(state) !== snapshotSig
        rawSaveStatus = editedDuringSave ? 'dirty' : 'saved'
        emitSnapshot()

        if (!editedDuringSave) {
          emitEvent({ type: 'cloud_saved', created: wasNew, silent: Boolean(options.silent) })
        }

        return true
      } catch (error) {
        if (disposed || contextVersion !== cloudContextVersion) return false
        failedSave = {
          quota: error instanceof CloudRequestError ? error.quota : null,
          canUpgrade: error instanceof CloudRequestError && error.canUpgrade,
          asCopy,
        }
        analytics.track('zine_cloud_save_failed', {
          mode,
          reason: failedSave.quota ? 'quota' : 'other',
        })
        if (failedSave.quota) {
          analytics.track('quota_reached', {
            quota: failedSave.quota,
            can_upgrade: failedSave.canUpgrade,
          })
        }
        rawSaveStatus = 'error'
        emitSnapshot()
        return false
      } finally {
        releaseImages?.()
        if (contextVersion === cloudContextVersion) {
          isSaving = false
          activeSavePromise = null
          emitSnapshot()
        }
      }
    }

    activeSavePromise = run()
    const ok = await activeSavePromise
    if (disposed || contextVersion !== cloudContextVersion) return false
    if (
      ok &&
      computeDocumentSignature(state) !== lastSavedSignature &&
      rawSaveStatus !== 'conflict'
    ) {
      return saveToCloud({ silent: options.silent })
    }
    if (ok) {
      await promoteLocalToCloudIfSettled()
    }
    return ok
  }

  async function recoverLocalDraft() {
    try {
      const record = await ports.storage.readLocal(owner)
      if (disposed || owner !== draftOwner(userId)) return
      if (!ports.storage.canAccess(owner)) throw new Error('Draft account changed')
      localRevision = record.revision
      if (!record.snapshot) return
      localImages = ports.storage.restoreImages(record.snapshot, record.images)
      applySnapshotToState(record.snapshot)
      history.reset(captureZineSnapshot(state))
      void ports.media.ensureFontsLoaded(Object.values(state.elements))
      localStatus = 'saved'
      emitSnapshot()
    } catch {
      localStatus = 'unavailable'
      emitSnapshot()
    }
  }

  async function consumePendingHandoff(editorSignIn: boolean): Promise<PendingDraftIntent | null> {
    const contextVersion = cloudContextVersion
    const pending = await ports.storage.loadHandoff().catch(() => null)
    if (!pending || disposed || contextVersion !== cloudContextVersion) return null

    if (pending.legacy) {
      if (ports.host.confirm('legacy_handoff')) {
        ports.media.downloadBlob(
          new Blob([pending.bytes], { type: 'application/vnd.fanzines+zip' }),
          'recovery.fanzine'
        )
        await ports.storage.clearHandoff(true)
      }
      return null
    }

    const isRemix = pending.intent === 'remix' || pending.intent === 'owner_remix'
    if (!isRemix && !editorSignIn) return null

    if (isRemix && hasDraft() && !ports.host.confirm('overwrite_remix')) {
      await ports.storage.clearHandoff()
      return null
    }

    try {
      const hydrated = await ports.media.unpackAndHydrateFanzine(pending.bytes)
      if (disposed || contextVersion !== cloudContextVersion) return null
      applyHydratedDocument(hydrated)
      history.reset(captureZineSnapshot(state))
      void ports.media.ensureFontsLoaded(Object.values(state.elements))

      if (isRemix) {
        await ports.storage.clearHandoff()
        emitEvent({ type: 'remix_loaded' })
        emitSnapshot()
        return pending.intent
      }

      savingHandoff = { guestRevision: pending.guestRevision }
      const saved = await saveToCloud({ forceNew: true })
      return saved ? pending.intent : null
    } catch {
      await ports.storage.clearHandoff()
      return null
    }
  }

  async function withRetainedSnapshot<T>(
    fn: (snapshot: ZineSnapshot) => Promise<T> | T
  ): Promise<T> {
    flushPendingText()
    const snapshot = captureZineSnapshot(state)
    const release = blobs.retainSnapshot(snapshot)
    try {
      return await fn(snapshot)
    } finally {
      release()
    }
  }

  return {
    get snapshot() {
      return currentSnapshot
    },

    subscribe(listener) {
      subscribers.add(listener)
      return () => {
        subscribers.delete(listener)
      }
    },

    onEvent(listener) {
      eventListeners.add(listener)
      return () => {
        eventListeners.delete(listener)
      }
    },

    async mount(options = {}) {
      if (disposed) {
        return {
          origin: 'blank',
          consumedIntent: null,
          openShareModal: false,
          confirmNewDraft: false,
        }
      }
      if (options.initialZine) {
        hydrateCloudZine(options.initialZine)
        mounted = true
        emitSnapshot()
        return {
          origin: 'cloud',
          consumedIntent: null,
          openShareModal: false,
          confirmNewDraft: false,
        }
      }

      resetCloudContext()
      await recoverLocalDraft()
      if (disposed) {
        return {
          origin: 'blank',
          consumedIntent: null,
          openShareModal: false,
          confirmNewDraft: false,
        }
      }

      let origin: ZineSessionMountResult['origin'] = hasDraft() ? 'local' : 'blank'
      const skipHandoff = Boolean(
        options.draftAction || options.hasRequestedTemplate || options.source === 'pwa-file'
      )
      const consumedIntent = skipHandoff
        ? null
        : await consumePendingHandoff(Boolean(userId !== undefined && options.editorSignIn))
      if (disposed) {
        return {
          origin: 'blank',
          consumedIntent: null,
          openShareModal: false,
          confirmNewDraft: false,
        }
      }

      localActive = cloudZineId === null && failedSave === null
      if (consumedIntent === 'remix' || consumedIntent === 'owner_remix') {
        origin = consumedIntent === 'remix' ? 'remix' : 'local'
        scheduleLocalSave()
        if (consumedIntent === 'remix') analytics.track('zine_remix_completed')
      } else if (consumedIntent) {
        origin = 'handoff'
      } else if (options.source === 'reader') {
        origin = 'reader'
      }

      const confirmNewDraft = options.draftAction === 'new' && hasDraft()
      if (
        options.draftAction === 'new' &&
        !hasDraft() &&
        userId === undefined &&
        localStatus === 'idle'
      ) {
        void ports.storage.clearHandoff()
      }

      mounted = true
      emitSnapshot()
      return {
        origin,
        consumedIntent,
        openShareModal: consumedIntent === 'publish',
        confirmNewDraft,
      }
    },

    handleVisibilityHidden() {
      if (disposed) return
      if (cloudZineId !== null && visibleSaveStatus() === 'dirty') {
        void saveToCloud({ silent: true })
      }
    },

    dispose() {
      if (disposed) return
      disposed = true
      localActive = false
      textEdit = null
      resetCloudContext()
      history.dispose()
      blobs.dispose(state.elements)
      emitSnapshot()
    },

    withRetainedSnapshot,

    doc: {
      selectPage(pageId) {
        if (disposed) return
        flushPendingText()
        if (state.selectedPageId === pageId && state.selectedElementId === null) return
        state = { ...state, selectedPageId: pageId, selectedElementId: null }
        emitSnapshot()
      },

      selectElement(id) {
        if (disposed) return
        if (textEdit && textEdit.id !== id) flushPendingText()
        if (id === null) {
          if (state.selectedElementId === null) return
          state = { ...state, selectedElementId: null }
          emitSnapshot()
          return
        }
        const element = state.elements[id]
        if (!element) return
        state = { ...state, selectedPageId: element.pageId, selectedElementId: id }
        emitSnapshot()
      },

      addElements(drafts, options = {}) {
        if (disposed || drafts.length === 0) return []
        flushPendingText()
        const targetPage = options.pageId ?? state.selectedPageId
        const nextElements = { ...state.elements }
        const nextPageList = [...state.pageElementIds[targetPage]]
        const createdIds: string[] = []

        for (const draft of drafts) {
          const id = ports.host.randomId()
          nextElements[id] = cloneElement({ ...draft, id, pageId: targetPage } as ZineElement)
          nextPageList.push(id)
          createdIds.push(id)
        }

        const selectMode = options.select ?? 'last'
        const selectedElementId =
          selectMode === 'none'
            ? state.selectedElementId
            : selectMode === 'first'
              ? createdIds[0]
              : createdIds.at(-1)!

        state = {
          ...state,
          selectedPageId: targetPage,
          selectedElementId,
          elements: nextElements,
          pageElementIds: { ...state.pageElementIds, [targetPage]: nextPageList },
        }
        notifyDocumentMutated({ recordCanvasHistory: true })
        return createdIds
      },

      updateElement(id, patch) {
        if (disposed) return
        const existing = state.elements[id]
        if (!existing) return
        const prevSrc = getElementImageSrc(existing)
        const nextElement = cloneElement({ ...existing, ...patch } as ZineElement)
        state = {
          ...state,
          elements: { ...state.elements, [id]: nextElement },
        }
        const nextSrc = getElementImageSrc(nextElement)
        if (prevSrc && prevSrc !== nextSrc) {
          blobs.requestRevoke(prevSrc)
        }
        notifyDocumentMutated({ recordCanvasHistory: true })
      },

      adjustTextHeight(id, height) {
        if (disposed) return
        const existing = state.elements[id]
        if (existing?.type !== 'text' || existing.height === height) return
        state = {
          ...state,
          elements: { ...state.elements, [id]: { ...existing, height } },
        }
        history.amendLatest(captureZineSnapshot(state))
        scheduleLocalSave()
        scheduleCloudAutosave()
        emitSnapshot()
      },

      deleteElement(id) {
        if (disposed) return
        if (textEdit?.id === id) textEdit = null
        if (!deleteElementInternal(id)) return
        notifyDocumentMutated({ recordCanvasHistory: true })
      },

      reorderElement(id, direction) {
        if (disposed) return
        const element = state.elements[id]
        if (!element) return
        const list = [...state.pageElementIds[element.pageId]]
        const index = list.indexOf(id)
        if (index < 0) return
        const target = direction === 'forward' ? index + 1 : index - 1
        if (target < 0 || target >= list.length) return
        ;[list[index], list[target]] = [list[target], list[index]]
        state = {
          ...state,
          pageElementIds: { ...state.pageElementIds, [element.pageId]: list },
        }
        notifyDocumentMutated({ recordCanvasHistory: true })
      },

      alignSelected(
        axis: 'horizontal' | 'vertical',
        alignment: HorizontalAlignment | VerticalAlignment
      ) {
        if (disposed || !state.selectedElementId) return
        const element = state.elements[state.selectedElementId]
        if (!element) return
        if (axis === 'horizontal') {
          if (!canAlignElementHorizontally(element)) return
          const x = getAlignedElementX(element, alignment as HorizontalAlignment)
          state = { ...state, elements: { ...state.elements, [element.id]: { ...element, x } } }
          notifyDocumentMutated({ recordCanvasHistory: true })
          return
        }
        if (!canAlignElementVertically(element)) return
        const y = getAlignedElementY(element, alignment as VerticalAlignment)
        state = { ...state, elements: { ...state.elements, [element.id]: { ...element, y } } }
        notifyDocumentMutated({ recordCanvasHistory: true })
      },

      fitSelected(fit) {
        if (disposed || !state.selectedElementId) return
        const element = state.elements[state.selectedElementId]
        if (!element) return
        const bounds = getPageFitBounds(element, fit)
        if (!bounds) return
        state = {
          ...state,
          elements: {
            ...state.elements,
            [element.id]: { ...element, ...bounds, rotation: 0 },
          },
        }
        notifyDocumentMutated({ recordCanvasHistory: true })
      },

      setPageStyle(pageId, patch) {
        if (disposed) return
        const targets = pageId === 'all' ? PAGE_IDS : [pageId]
        const nextStyles = { ...state.pageStyles }
        for (const target of targets) {
          nextStyles[target] = { ...nextStyles[target], ...patch }
        }
        state = { ...state, pageStyles: nextStyles }
        notifyDocumentMutated({ recordCanvasHistory: true })
      },

      setMeta(patch) {
        if (disposed) return
        const nextMeta: ZineDocumentMeta = {
          title: patch.title ?? state.documentMeta?.title ?? '',
          createdAt: state.documentMeta?.createdAt ?? null,
        }
        const persistedMetaChanged =
          patch.title !== undefined ||
          patch.exportGuides !== undefined ||
          patch.exportSafeMargins !== undefined
        state = {
          ...state,
          previewGuides: patch.previewGuides ?? state.previewGuides,
          exportGuides: patch.exportGuides ?? state.exportGuides,
          exportSafeMargins: patch.exportSafeMargins ?? state.exportSafeMargins,
          documentMeta: nextMeta,
        }
        if (persistedMetaChanged) {
          notifyDocumentMutated({ recordCanvasHistory: false })
        } else {
          emitSnapshot()
        }
      },

      replaceDocument(document, options) {
        if (disposed) return
        flushPendingText()
        if (options?.undoable) {
          history.setReplaceUndo({
            kind: options.undoable.kind,
            label: options.undoable.label,
            snapshot: captureZineSnapshot(state),
            previewGuides: state.previewGuides,
          })
        } else {
          history.dismissReplaced()
        }
        detachLocalCloudCreateIfNeeded()
        applyHydratedDocument(document)
        history.reset(captureZineSnapshot(state))
        scheduleLocalSave()
        scheduleCloudAutosave()
        emitSnapshot()
      },

      discardToBlank(options) {
        if (disposed || cloudZineId !== null) return false
        flushPendingText()
        if (hasDraft()) {
          history.setReplaceUndo({
            kind: 'discard',
            label: options?.undoLabel ?? 'discard',
            snapshot: captureZineSnapshot(state),
            previewGuides: state.previewGuides,
          })
        }
        detachLocalCloudCreateIfNeeded()
        const previousElements = state.elements
        state = createInitialZineState()
        blobs.requestRevokeDropped(previousElements, state.elements)
        history.reset(captureZineSnapshot(state))
        scheduleLocalSave()
        emitSnapshot()
        return true
      },

      textEdit: {
        begin(elementId) {
          if (disposed) return false
          const element = state.elements[elementId]
          if (element?.type !== 'text') return false
          if (textEdit && textEdit.id !== elementId) flushPendingText()
          textEdit = {
            id: elementId,
            text: element.text,
            height: element.height,
            isDirty: false,
          }
          emitSnapshot()
          return true
        },

        update(text, height) {
          if (disposed || !textEdit) return
          const element = state.elements[textEdit.id]
          if (element?.type !== 'text') return
          textEdit = {
            ...textEdit,
            text,
            height,
            isDirty: text !== element.text,
          }
          scheduleLocalSave()
          emitSnapshot()
        },

        syncWithoutClosing() {
          if (disposed || !textEdit) return
          const element = state.elements[textEdit.id]
          if (element?.type !== 'text' || !textEdit.text.trim()) return
          if (textEdit.text === element.text && textEdit.height === element.height) return
          state = {
            ...state,
            elements: {
              ...state.elements,
              [textEdit.id]: { ...element, text: textEdit.text, height: textEdit.height },
            },
          }
          textEdit = { ...textEdit, isDirty: false }
          notifyDocumentMutated({ recordCanvasHistory: true })
        },

        commit() {
          if (disposed) return
          flushPendingText()
        },

        cancel() {
          if (disposed || !textEdit) return
          textEdit = null
          scheduleLocalSave()
          emitSnapshot()
        },
      },
    },

    history: {
      undo() {
        if (disposed || isSaving) return false
        flushPendingText()
        const stepped = history.step(-1)
        if (!stepped) return false
        if (stepped.kind === 'discard') {
          applySnapshotToState(stepped.snapshot, { previewGuides: stepped.previewGuides })
        } else {
          applySnapshotToState(stepped.snapshot, { preserveMeta: true })
        }
        scheduleLocalSave()
        scheduleCloudAutosave()
        emitSnapshot()
        return true
      },

      redo() {
        if (disposed || isSaving) return false
        flushPendingText()
        const stepped = history.step(1)
        if (!stepped || stepped.kind !== 'canvas') return false
        applySnapshotToState(stepped.snapshot, { preserveMeta: true })
        scheduleLocalSave()
        scheduleCloudAutosave()
        emitSnapshot()
        return true
      },

      beginGesture() {
        if (disposed) return
        history.beginGesture()
        emitSnapshot()
      },

      endGesture() {
        if (disposed) return
        const outcome = history.endGesture(captureZineSnapshot(state))
        if (outcome.recorded) {
          emitEvent({ type: 'canvas_edited', before: outcome.before, after: outcome.after! })
        }
        emitSnapshot()
      },

      restoreReplaced(token) {
        if (disposed || isSaving) return false
        flushPendingText()
        const restored = history.restoreReplaced(token)
        if (!restored) return false
        detachLocalCloudCreateIfNeeded()
        applySnapshotToState(restored.snapshot, { previewGuides: restored.previewGuides })
        scheduleLocalSave()
        scheduleCloudAutosave()
        emitSnapshot()
        return true
      },

      dismissReplaced(token) {
        if (disposed) return
        history.dismissReplaced(token)
        emitSnapshot()
      },
    },

    sync: {
      saveToCloud,

      async retryCloudSave() {
        return saveToCloud({ forceNew: failedSave?.asCopy === true })
      },

      retryLocalSave() {
        if (
          disposed ||
          !localActive ||
          localStatus === 'unavailable' ||
          localStatus === 'conflict'
        ) {
          return
        }
        scheduleLocalSave()
        emitSnapshot()
      },

      hydrateCloudZine,

      async publish(input) {
        if (disposed) return { ok: false, reason: 'publish_failed' }
        if (cloudPublication?.isTakenDown) return { ok: false, reason: 'taken_down' }
        if (isPublishing || isUnpublishing) return { ok: false, reason: 'publish_failed' }

        const contextVersion = cloudContextVersion
        isPublishing = true
        emitSnapshot()
        try {
          flushPendingText()
          if (cloudZineId === null || visibleSaveStatus() !== 'saved') {
            const saved = await saveToCloud({ silent: true })
            if (
              disposed ||
              contextVersion !== cloudContextVersion ||
              !saved ||
              cloudZineId === null ||
              visibleSaveStatus() !== 'saved'
            ) {
              return { ok: false, reason: 'save_failed' }
            }
          }

          const targetId = cloudZineId
          const [cover, ogImage] = await withRetainedSnapshot(async (snapshot) => {
            const fullState: ZineState = { ...state, ...snapshot }
            return Promise.all([
              ports.media.renderCoverPreview(fullState),
              ports.media.renderOgCard(fullState, {
                title: input.title || state.documentMeta?.title || input.fallbackTitle,
                authorName: input.authorName || null,
                badgeText: input.ogBadgeText,
              }),
            ])
          })

          if (disposed || contextVersion !== cloudContextVersion || cloudZineId !== targetId) {
            return { ok: false, reason: 'publish_failed' }
          }

          const result = await ports.cloud.publishZine({
            zineId: targetId,
            title: input.title,
            description: input.description,
            authorName: input.authorName,
            allowDownloadFanzine: input.allowDownloadFanzine,
            cover,
            ogImage,
          })

          if (disposed || contextVersion !== cloudContextVersion || cloudZineId !== targetId) {
            return { ok: false, reason: 'publish_failed' }
          }

          if (!result.ok) {
            return { ok: false, reason: 'publish_failed', message: result.message }
          }

          const wasLive = Boolean(cloudPublication?.isPubliclyReadable)
          cloudPublication = result.data
          emitSnapshot()
          return { ok: true, publication: result.data, wasLive }
        } catch {
          return { ok: false, reason: 'publish_failed' }
        } finally {
          if (contextVersion === cloudContextVersion) {
            isPublishing = false
            emitSnapshot()
          }
        }
      },

      async unpublish() {
        if (disposed || cloudZineId === null) return { ok: false, reason: 'not_cloud' }
        if (isUnpublishing || isPublishing) return { ok: false, reason: 'unpublish_failed' }

        const contextVersion = cloudContextVersion
        const targetId = cloudZineId
        isUnpublishing = true
        emitSnapshot()
        try {
          const result = await ports.cloud.unpublishZine(targetId)
          if (disposed || contextVersion !== cloudContextVersion || cloudZineId !== targetId) {
            return { ok: false, reason: 'unpublish_failed' }
          }
          if (!result.ok) return { ok: false, reason: 'unpublish_failed' }
          cloudPublication = result.data
          emitSnapshot()
          return { ok: true, publication: result.data }
        } catch {
          return { ok: false, reason: 'unpublish_failed' }
        } finally {
          if (contextVersion === cloudContextVersion) {
            isUnpublishing = false
            emitSnapshot()
          }
        }
      },

      async prepareGuestHandoff(intent) {
        if (disposed || isStartingHandoff) return false
        flushPendingText()
        const contextVersion = cloudContextVersion
        isStartingHandoff = true
        emitSnapshot()
        analytics.track('zine_cloud_save_requested', { intent, mode: 'guest' })

        try {
          if (hasDraft()) {
            // Bind packed bytes and guestRevision to the exact same snapshot.
            // If edits land while packing, repack so newer work is never retired behind older bytes.
            let packedBytes: Uint8Array<ArrayBuffer> | null = null
            let packedRevision: number | undefined
            for (let attempt = 0; attempt < 3; attempt++) {
              await localWriting
              if (disposed || contextVersion !== cloudContextVersion) return false
              const snapshot: ZineState = { ...state, ...captureZineSnapshot(state) }
              const snapshotSig = computeDocumentSignature(snapshot)
              const revisionForSnapshot =
                localStatus === 'saved' && !localDirty ? localRevision : undefined
              const packed = await ports.media.packFanzine(snapshot, { locale: config.locale })
              if (disposed || contextVersion !== cloudContextVersion) return false
              packedBytes = packed.bytes
              const stillCurrent =
                computeDocumentSignature(state) === snapshotSig &&
                !localDirty &&
                localRevision === revisionForSnapshot
              if (stillCurrent) {
                packedRevision = revisionForSnapshot
                break
              }
              packedRevision = undefined
            }
            if (!packedBytes) return false
            await ports.storage.saveHandoff(packedBytes, intent, packedRevision)
          } else {
            await ports.storage.clearHandoff()
          }

          if (disposed || contextVersion !== cloudContextVersion) return false
          analytics.track('sign_in_started', { intent })
          ports.host.redirectToSignIn(config.locale, {
            onFinish: () => {
              isStartingHandoff = false
              emitSnapshot()
            },
            onCancel: () => {
              isStartingHandoff = false
              emitSnapshot()
            },
          })
          return true
        } catch {
          isStartingHandoff = false
          emitEvent({ type: 'handoff_failed' })
          emitSnapshot()
          return false
        }
      },

      async flushLocalWrites() {
        await localWriting
      },
    },
  }
}
