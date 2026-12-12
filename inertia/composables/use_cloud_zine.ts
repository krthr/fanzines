import { computed, ref } from 'vue'
import { useRouter } from '@adonisjs/inertia/vue'
import type { Data } from '@generated/data'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import { useI18n } from '~/composables/use_i18n'
import {
  registerZineSessionReset,
  retainSnapshotObjectUrls,
  useZineStore,
} from '~/composables/use_zine_store'
import { useZineToast } from '~/composables/use_zine_toast'
import type {
  ZineAssetRecord,
  ZineDocumentElement,
  ZineDocumentPage,
  ZineDocumentV1,
} from '~/types/fanzine_file'
import { PAGE_IDS, isFillableShapeElement, type PageStyle, type ZineState } from '~/types/zine'
import {
  rewriteCloudAssetUrl,
  rewriteElementsImageSrcs,
  rewriteSyncedAssetUrls,
} from '~/utils/cloud_asset_urls'
import {
  clearPendingCloudDraft,
  loadPendingCloudDraft,
  savePendingCloudDraft,
  type PendingDraftIntent,
} from '~/utils/cloud_handoff_idb'
import {
  hydrateUnpackedFanzineInBrowser,
  packZineStateToBytes,
  renderCoverPreview,
  resolveBrowserAssetBytes,
} from '~/utils/fanzine_browser'
import {
  formatAssetRef,
  getCanonicalAssetExtension,
  hydrateZineDocumentToState,
  sanitizeBasename,
  unpackFanzineArchive,
} from '~/utils/fanzine_format'
import { triggerBlobDownload } from '~/utils/download'
import { writeLocalDraft } from '~/utils/local_draft_idb'
import { ensureZineFontsLoaded } from '~/utils/zine_fonts'
import { PAGE_H, PAGE_W } from '~/utils/zine_layout'

export type CloudSaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict'

export type CloudConflictInfo = {
  currentVersion: number
  updatedAt: string
}

type UploadedAssetInfo = {
  sha256: string
  mimeType: ZineAssetRecord['mimeType']
  bytes: number
  naturalWidth?: number
  naturalHeight?: number
}

const AUTOSAVE_DELAY_MS = 2500

const cloudZineId = ref<number | null>(null)
const cloudVersion = ref<number>(1)
const cloudPublication = ref<Data.ZinePublication | null>(null)
const saveStatus = ref<CloudSaveStatus>('idle')
const failedSave = ref<{
  quota: 'images' | 'drafts' | null
  canUpgrade: boolean
  asCopy: boolean
} | null>(null)
const conflictInfo = ref<CloudConflictInfo | null>(null)
const isSaving = ref(false)
const isStartingHandoff = ref(false)

const syncedSrcToAsset = new Map<string, UploadedAssetInfo>()
let uploadSession: string | undefined
let lastSavedSignature = ''
let lastSavedCoverSignature = ''
let autosaveTimer: number | null = null
let activeSavePromise: Promise<boolean> | null = null
let cloudContextVersion = 0
let savingHandoff: { guestRevision?: number } | null = null

function readXsrfToken(): string | null {
  if (typeof document === 'undefined') return null
  const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/)
  return match ? decodeURIComponent(match[1]) : null
}

export function buildJsonHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  const token = readXsrfToken()
  if (token) {
    headers['X-XSRF-TOKEN'] = token
  }
  return headers
}

function computeCoverSignature(
  elements: ReturnType<typeof useZineStore>['state']['value']['elements'],
  pageElementIds: ReturnType<typeof useZineStore>['state']['value']['pageElementIds'],
  pageStyles: ReturnType<typeof useZineStore>['state']['value']['pageStyles']
): string {
  const coverIds = pageElementIds['front-cover'] ?? []
  const coverElements = coverIds.map((id) => elements[id]).filter(Boolean)
  return JSON.stringify({
    style: pageStyles['front-cover'],
    elements: coverElements,
  })
}

function computeDocumentSignature(
  state: ReturnType<typeof useZineStore>['state']['value']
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

class CloudRequestError extends Error {
  constructor(
    readonly quota: 'images' | 'drafts' | null,
    readonly canUpgrade: boolean
  ) {
    super('Cloud save failed')
  }

  static async fromResponse(response: Response, resource: 'images' | 'drafts') {
    const body = await response.json().catch(() => null)
    const quota =
      body?.code === 'E_ZINE_QUOTA_EXCEEDED'
        ? body.quota === 'images'
          ? 'images'
          : resource
        : null
    return new CloudRequestError(quota, body?.canUpgrade === true)
  }
}

async function uploadLocalAsset(src: string): Promise<UploadedAssetInfo> {
  const cached = syncedSrcToAsset.get(src)
  if (cached) {
    return cached
  }

  const rawBytes = await resolveBrowserAssetBytes(src)
  const blob = new Blob([rawBytes])
  const form = new FormData()
  form.append('file', blob, 'image.png')
  // Each editor can be saving the same image independently in another tab.
  uploadSession ??= globalThis.crypto?.randomUUID?.()
  if (uploadSession) form.append('uploadSession', uploadSession)

  const response = await fetch('/zine-assets', {
    method: 'POST',
    credentials: 'same-origin',
    headers: buildJsonHeaders(),
    body: form,
  })

  if (!response.ok) {
    throw await CloudRequestError.fromResponse(response, 'images')
  }

  const json = (await response.json()) as {
    data: {
      sha256: string
      mimeType: ZineAssetRecord['mimeType']
      bytes: { raw: number }
      naturalWidth: number | null
      naturalHeight: number | null
    }
  }

  const uploaded: UploadedAssetInfo = {
    sha256: json.data.sha256,
    mimeType: json.data.mimeType,
    bytes: json.data.bytes.raw,
    ...(json.data.naturalWidth ? { naturalWidth: json.data.naturalWidth } : {}),
    ...(json.data.naturalHeight ? { naturalHeight: json.data.naturalHeight } : {}),
  }
  syncedSrcToAsset.set(src, uploaded)
  return uploaded
}

function clearAutosaveTimer() {
  if (autosaveTimer === null || typeof window === 'undefined') return
  window.clearTimeout(autosaveTimer)
  autosaveTimer = null
}

function resetCloudContext() {
  cloudContextVersion += 1
  savingHandoff = null
  isStartingHandoff.value = false
  clearAutosaveTimer()
  activeSavePromise = null
  isSaving.value = false
  cloudZineId.value = null
  cloudVersion.value = 1
  cloudPublication.value = null
  saveStatus.value = 'idle'
  failedSave.value = null
  conflictInfo.value = null
  syncedSrcToAsset.clear()
  uploadSession = undefined
  lastSavedSignature = ''
  lastSavedCoverSignature = ''
}

registerZineSessionReset(resetCloudContext)

export function useCloudZine() {
  const { state, hasDraft, loadDocument, captureSnapshot, rewriteImageSrcs } = useZineStore()
  const { t, locale, currentLocale } = useI18n()
  const toast = useZineToast()
  const inertiaRouter = useRouter()
  const { trackZineEvent } = useZineAnalytics()

  const isCloudDraft = computed(() => cloudZineId.value !== null)
  const hasUnpublishedChanges = computed(() => {
    if (!cloudPublication.value || !cloudPublication.value.isPubliclyReadable) {
      return false
    }
    return cloudVersion.value > cloudPublication.value.publishedVersion
  })

  function hydrateCloudZine(zine: Data.Zine.Variants['forEditor']) {
    cloudContextVersion += 1
    clearAutosaveTimer()
    activeSavePromise = null
    isSaving.value = false
    syncedSrcToAsset.clear()
    uploadSession = undefined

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
      const url = assetUrls[assetId]
      const record = doc.assets?.[assetId]
      return {
        src: url ?? '',
        naturalWidth: record?.naturalWidth,
        naturalHeight: record?.naturalHeight,
      }
    })

    loadDocument(hydrated)
    void ensureZineFontsLoaded(Object.values(state.value.elements))

    cloudZineId.value = zine.id
    cloudVersion.value = zine.version
    cloudPublication.value = zine.publication ?? null
    conflictInfo.value = null
    failedSave.value = null
    lastSavedSignature = computeDocumentSignature(state.value)
    lastSavedCoverSignature = computeCoverSignature(
      state.value.elements,
      state.value.pageElementIds,
      state.value.pageStyles
    )
    saveStatus.value = 'saved'
  }

  function setTitle(nextTitle: string) {
    if (!state.value.documentMeta) {
      state.value.documentMeta = { title: nextTitle, createdAt: null }
    } else {
      state.value.documentMeta.title = nextTitle
    }
  }

  function markDirtyAndScheduleAutosave() {
    if (!isCloudDraft.value) return
    // An in-flight save checks for newer edits when it finishes. A failed
    // save stays paused until retry so edits cannot dismiss recovery actions.
    if (isSaving.value || conflictInfo.value || failedSave.value) return

    clearAutosaveTimer()
    if (computeDocumentSignature(state.value) === lastSavedSignature) {
      saveStatus.value = 'saved'
      return
    }

    saveStatus.value = 'dirty'
    if (typeof window !== 'undefined') {
      autosaveTimer = window.setTimeout(() => {
        autosaveTimer = null
        void saveToCloud({ silent: true })
      }, AUTOSAVE_DELAY_MS)
    }
  }

  async function buildCloudDocumentPayload(snapshot: ZineState): Promise<ZineDocumentV1> {
    const nowIso = new Date().toISOString()
    const title = (snapshot.documentMeta?.title ?? '').trim().slice(0, 200)
    const createdAt = snapshot.documentMeta?.createdAt ?? nowIso
    const assetRecords: Record<string, ZineAssetRecord> = {}
    const pages: ZineDocumentPage[] = []

    for (const pageId of PAGE_IDS) {
      const style: PageStyle = { ...snapshot.pageStyles[pageId] }
      const elements: ZineDocumentElement[] = []
      const ids = snapshot.pageElementIds[pageId] ?? []

      for (const id of ids) {
        const element = snapshot.elements[id]
        if (!element) continue

        if (element.type === 'image') {
          const uploaded = await uploadLocalAsset(element.src)
          const ext = getCanonicalAssetExtension(uploaded.mimeType)
          const safeFileName = sanitizeBasename(element.fileName)
          assetRecords[uploaded.sha256] = {
            id: uploaded.sha256,
            path: `assets/${uploaded.sha256}.${ext}`,
            mimeType: uploaded.mimeType,
            bytes: uploaded.bytes,
            ...(uploaded.naturalWidth ? { naturalWidth: uploaded.naturalWidth } : {}),
            ...(uploaded.naturalHeight ? { naturalHeight: uploaded.naturalHeight } : {}),
            ...(safeFileName ? { fileName: safeFileName } : {}),
          }
          const copy = { ...element } as Record<string, unknown>
          delete copy.pageId
          elements.push({
            ...(copy as Omit<typeof element, 'pageId'>),
            src: formatAssetRef(uploaded.sha256),
          })
          continue
        }

        if (isFillableShapeElement(element) && element.fillImage) {
          const uploaded = await uploadLocalAsset(element.fillImage.src)
          const ext = getCanonicalAssetExtension(uploaded.mimeType)
          const safeFileName = sanitizeBasename(element.fillImage.fileName)
          assetRecords[uploaded.sha256] = {
            id: uploaded.sha256,
            path: `assets/${uploaded.sha256}.${ext}`,
            mimeType: uploaded.mimeType,
            bytes: uploaded.bytes,
            ...(uploaded.naturalWidth ? { naturalWidth: uploaded.naturalWidth } : {}),
            ...(uploaded.naturalHeight ? { naturalHeight: uploaded.naturalHeight } : {}),
            ...(safeFileName ? { fileName: safeFileName } : {}),
          }
          const copy = { ...element } as Record<string, unknown>
          delete copy.pageId
          elements.push({
            ...(copy as Omit<typeof element, 'pageId'>),
            fillImage: {
              ...element.fillImage,
              src: formatAssetRef(uploaded.sha256),
            },
          })
          continue
        }

        const copy = { ...element } as Record<string, unknown>
        delete copy.pageId
        elements.push(copy as ZineDocumentElement)
      }

      pages.push({ id: pageId, style, elements })
    }

    return {
      schemaVersion: 1,
      format: 'mini-8',
      paperSize: 'a4',
      pageUnits: { width: PAGE_W, height: PAGE_H },
      metadata: {
        title,
        createdAt,
        updatedAt: nowIso,
        locale: locale.value,
      },
      print: {
        guides: Boolean(snapshot.exportGuides),
        safeMargins: snapshot.exportSafeMargins !== false,
      },
      pages,
      assets: assetRecords,
    }
  }

  function updateBrowserUrlToDraft(zineId: number) {
    if (typeof window === 'undefined') return
    const targetPath = currentLocale.value?.isDefault
      ? `/zines/${zineId}/edit`
      : `/${locale.value}/zines/${zineId}/edit`
    if (window.location.pathname === targetPath) return
    // Clear Inertia's /editor history payload so browser Back fetches the saved draft from the server.
    window.history.replaceState({}, '', targetPath)
  }

  async function saveToCloud(
    options: { silent?: boolean; forceNew?: boolean } = {}
  ): Promise<boolean> {
    const contextVersion = cloudContextVersion
    while (activeSavePromise) {
      const previousResult = await activeSavePromise
      if (contextVersion !== cloudContextVersion) return false
      if (!previousResult) return false
      if (!options.forceNew && computeDocumentSignature(state.value) === lastSavedSignature) {
        return true
      }
    }

    const asCopy = options.forceNew === true
    if (conflictInfo.value && !asCopy) return false

    clearAutosaveTimer()
    const mode = asCopy ? 'copy' : options.silent ? 'auto' : 'manual'
    if (!options.silent && !savingHandoff) trackZineEvent('zine_cloud_save_requested', { mode })
    const run = async (): Promise<boolean> => {
      isSaving.value = true
      saveStatus.value = 'saving'
      failedSave.value = null

      let releaseImages: (() => void) | undefined
      try {
        const snapshot = { ...state.value, ...captureSnapshot() }
        // Later uploads still need their blob URLs if the user deletes an image mid-save.
        releaseImages = retainSnapshotObjectUrls(snapshot)
        let snapshotSig = computeDocumentSignature(snapshot)
        let coverSig = computeCoverSignature(
          snapshot.elements,
          snapshot.pageElementIds,
          snapshot.pageStyles
        )
        const creatingNew = asCopy || cloudZineId.value === null
        const targetZineId = cloudZineId.value
        const expectedVersion = cloudVersion.value
        const needsCover = creatingNew || coverSig !== lastSavedCoverSignature

        const doc = await buildCloudDocumentPayload(snapshot)
        if (contextVersion !== cloudContextVersion) return false

        const preview = needsCover ? await renderCoverPreview(snapshot) : null
        if (contextVersion !== cloudContextVersion) return false

        const form = new FormData()
        if (uploadSession) form.append('uploadSession', uploadSession)
        form.append('title', doc.metadata.title)
        if (doc.metadata.locale) {
          form.append('locale', doc.metadata.locale)
        }
        form.append('document', JSON.stringify(doc))
        if (!creatingNew) {
          form.append('expectedVersion', String(expectedVersion))
        }
        if (preview) {
          const ext = preview.mimeType === 'image/png' ? 'png' : 'webp'
          form.append(
            'cover',
            new Blob([preview.bytes], { type: preview.mimeType }),
            `cover.${ext}`
          )
        }

        const url = creatingNew ? '/zines' : `/zines/${targetZineId}`
        const method = creatingNew ? 'POST' : 'PATCH'

        const response = await fetch(url, {
          method,
          credentials: 'same-origin',
          headers: buildJsonHeaders(),
          body: form,
        })
        if (contextVersion !== cloudContextVersion) return false

        if (response.status === 409) {
          const conflictBody = (await response.json().catch(() => null)) as {
            currentVersion?: number
            updatedAt?: string
          } | null
          if (contextVersion !== cloudContextVersion) return false
          conflictInfo.value = {
            currentVersion: conflictBody?.currentVersion ?? expectedVersion + 1,
            updatedAt: conflictBody?.updatedAt ?? new Date().toISOString(),
          }
          trackZineEvent('zine_cloud_save_failed', { mode, reason: 'conflict' })
          saveStatus.value = 'conflict'
          return false
        }

        if (!response.ok) {
          throw await CloudRequestError.fromResponse(response, 'drafts')
        }

        const json = (await response.json()) as {
          data: Data.Zine.Variants['forSaveResult']
        }
        if (contextVersion !== cloudContextVersion) return false

        if (creatingNew || !options.silent) {
          trackZineEvent('zine_cloud_save_succeeded', {
            mode,
            created: creatingNew,
            handoff: Boolean(savingHandoff),
          })
        }
        const wasNew = creatingNew
        cloudZineId.value = json.data.id
        cloudVersion.value = json.data.version
        if (wasNew) {
          cloudPublication.value = null
          updateBrowserUrlToDraft(json.data.id)
        }
        let rewroteSnapshotAssets = false
        const savedAssetIds = new Set(Object.keys(doc.assets))
        if (savedAssetIds.size > 0) {
          const rewriteUrl = (src: string) =>
            rewriteCloudAssetUrl(src, json.data.id, savedAssetIds)
          rewriteImageSrcs(rewriteUrl)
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
          void clearPendingCloudDraft()
          if (guestRevision) void writeLocalDraft('guest', guestRevision).catch(() => {})
        }
        conflictInfo.value = null
        lastSavedSignature = snapshotSig
        if (needsCover || rewroteSnapshotAssets) {
          lastSavedCoverSignature = coverSig
        }

        const editedDuringSave = computeDocumentSignature(state.value) !== snapshotSig
        if (editedDuringSave) {
          saveStatus.value = 'dirty'
        } else {
          saveStatus.value = 'saved'
        }

        if (!options.silent && !editedDuringSave) {
          toast.add({
            title: wasNew ? t('zines.toast.savedNew') : t('zines.toast.saved'),
          })
        }

        return true
      } catch (error) {
        if (contextVersion !== cloudContextVersion) return false
        failedSave.value = {
          quota: error instanceof CloudRequestError ? error.quota : null,
          canUpgrade: error instanceof CloudRequestError && error.canUpgrade,
          asCopy,
        }
        const { quota, canUpgrade } = failedSave.value
        trackZineEvent('zine_cloud_save_failed', { mode, reason: quota ? 'quota' : 'other' })
        if (quota) trackZineEvent('quota_reached', { quota, can_upgrade: canUpgrade })
        saveStatus.value = 'error'
        return false
      } finally {
        releaseImages?.()
        if (contextVersion === cloudContextVersion) {
          isSaving.value = false
          activeSavePromise = null
        }
      }
    }

    activeSavePromise = run()
    const ok = await activeSavePromise
    if (contextVersion !== cloudContextVersion) return false
    if (
      ok &&
      computeDocumentSignature(state.value) !== lastSavedSignature &&
      saveStatus.value !== 'conflict'
    ) {
      return saveToCloud({ silent: options.silent })
    }
    return ok
  }

  async function prepareGuestSignInHandoff(
    intent: 'save' | 'publish',
    savedRevision: () => Promise<number | undefined>
  ) {
    if (typeof window === 'undefined' || isStartingHandoff.value) return
    const contextVersion = cloudContextVersion
    isStartingHandoff.value = true
    trackZineEvent('zine_cloud_save_requested', { intent, mode: 'guest' })

    try {
      if (hasDraft.value) {
        const packed = await packZineStateToBytes(state.value, { locale: locale.value })
        const revision = await savedRevision()
        if (contextVersion !== cloudContextVersion) return
        await savePendingCloudDraft(packed.bytes, intent, revision)
      } else {
        await clearPendingCloudDraft()
      }

      if (contextVersion !== cloudContextVersion) return
      trackZineEvent('sign_in_started', { intent })
      inertiaRouter.post(
        { route: 'social_auth.redirect', routeParams: { provider: 'google' } },
        { next: 'editor', locale: locale.value },
        {
          onFinish: () => {
            isStartingHandoff.value = false
          },
          onCancel: () => {
            isStartingHandoff.value = false
          },
        }
      )
    } catch {
      isStartingHandoff.value = false
      toast.add({
        color: 'error',
        title: t('zines.errors.handoffFailed'),
      })
    }
  }

  async function consumePendingHandoff(editorSignIn: boolean): Promise<PendingDraftIntent | null> {
    const contextVersion = cloudContextVersion
    const pending = await loadPendingCloudDraft().catch(() => null)
    if (!pending || contextVersion !== cloudContextVersion) return null

    // The old fixed key has no originating tab or account. Never auto-upload it.
    if (pending.legacy) {
      if (window.confirm(t('zines.local.legacy'))) {
        triggerBlobDownload(
          new Blob([pending.bytes], { type: 'application/vnd.fanzines+zip' }),
          'recovery.fanzine'
        )
        await clearPendingCloudDraft(true)
      }
      return null
    }
    const isRemix = pending.intent === 'remix' || pending.intent === 'owner_remix'
    if (!isRemix && !editorSignIn) return null

    if (isRemix && hasDraft.value && !window.confirm(t('zines.local.remix'))) {
      await clearPendingCloudDraft()
      return null
    }

    try {
      const unpacked = await unpackFanzineArchive(pending.bytes)
      const hydrated = await hydrateUnpackedFanzineInBrowser(unpacked)
      if (contextVersion !== cloudContextVersion) return null
      loadDocument(hydrated)
      void ensureZineFontsLoaded(Object.values(state.value.elements))

      if (isRemix) {
        await clearPendingCloudDraft()
        toast.add({ title: t('reader.remixLoaded') })
        return pending.intent
      }

      // A retry can complete this handoff after the initial request fails.
      savingHandoff = { guestRevision: pending.guestRevision }
      const saved = await saveToCloud({ forceNew: true })
      return saved ? pending.intent : null
    } catch {
      await clearPendingCloudDraft()
      return null
    }
  }

  function setPublication(pub: Data.ZinePublication | null) {
    cloudPublication.value = pub
  }

  return {
    cloudZineId,
    cloudVersion,
    cloudPublication,
    isCloudDraft,
    hasUnpublishedChanges,
    saveStatus,
    failedSave,
    conflictInfo,
    isSaving,
    isStartingHandoff,
    hydrateCloudZine,
    resetCloudContext,
    setTitle,
    markDirtyAndScheduleAutosave,
    saveToCloud,
    prepareGuestSignInHandoff,
    consumePendingHandoff,
    setPublication,
  }
}
