import { ZineDocumentParser } from '../../shared/fanzine/document.js'
import { client } from '~/client'
import { computed, ref } from 'vue'
import { usePage } from '@inertiajs/vue3'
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
import type { ZineAssetRecord, ZineDocumentV1 } from '~/types/fanzine_file'
import { PAGE_IDS, getElementImageSrc, type ZineState } from '~/types/zine'
import {
  hydrateCloudDocument,
  rewriteCloudAssetUrl,
  rewriteElementsImageSrcs,
  rewriteSyncedAssetUrls,
} from '~/utils/cloud_asset_urls'
import { privateTabLocked, verifyPrivateTab } from '~/utils/draft_session'
import { buildJsonHeaders } from '~/utils/http'
import {
  clearPendingCloudDraft,
  loadPendingCloudDraft,
  savePendingCloudDraft,
  updatePendingCloudDraft,
  type PendingCloudDraftFailure,
} from '~/utils/cloud_handoff_idb'
import {
  hydrateUnpackedFanzineInBrowser,
  packZineStateToBytes,
  renderCoverPreview,
  resolveBrowserAssetBytes,
} from '~/utils/fanzine_browser'
import {
  buildZineDocumentFromState,
  getCanonicalAssetExtension,
  sanitizeBasename,
  unpackFanzineArchive,
} from '~/utils/fanzine_format'
import { triggerBlobDownload } from '~/utils/download'
import { writeLocalDraft } from '~/utils/local_draft_idb'
import { sha256Hex } from '~/utils/sha256'
import { setSignedImageUrls } from '~/utils/zine_image_cache'
import { ensureZineFontsLoaded } from '~/utils/zine_fonts'
import { getPageElements } from '~/utils/zine_layout'

export type CloudSaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict'
export type CloudSaveMode = 'auto' | 'manual' | 'copy' | 'share' | 'publish'
export type CloudConflictInfo = { currentVersion: number; updatedAt: string }
export type ConsumedHandoff =
  | { kind: 'remix'; intent: 'remix' | 'owner_remix' }
  | { kind: 'cloud'; intent: 'save' | 'publish'; savePromise: Promise<boolean> | null }

type ActiveHandoff = {
  key?: string
  guestRevision?: number
  userId: number
  initialSignature: string
  initialCoverSignature: string
}

type UploadedAssetInfo = {
  sha256: string
  mimeType: ZineAssetRecord['mimeType']
  bytes: number
  naturalWidth?: number
  naturalHeight?: number
}

const AUTOSAVE_DELAY_MS = 2500
const MAX_CONCURRENT_UPLOADS = 4

const cloudZineId = ref<number | null>(null)
export const isCloudDraft = computed(() => cloudZineId.value !== null)
const cloudVersion = ref<number>(1)
const cloudPublication = ref<Data.ZinePublication | null>(null)
const saveStatus = ref<CloudSaveStatus>('idle')
const failedSave = ref<{
  quota: 'images' | 'drafts' | null
  canUpgrade: boolean
  asCopy: boolean
  expired?: boolean
} | null>(null)
const conflictInfo = ref<CloudConflictInfo | null>(null)
const isSaving = ref(false)
const isStartingHandoff = ref(false)
const hasPendingHandoff = ref(false)

const syncedSrcToAsset = new Map<string, UploadedAssetInfo>()
let cloudOwnerId: number | undefined
let needsVerification = false
let unconfirmedUpdate: {
  document: ZineDocumentV1
  signature: string
  coverSignature: string
} | null = null
let uploadSession: string | undefined
let lastSavedSignature = ''
let lastSavedCoverSignature = ''
let autosaveTimer: number | null = null
let activeUpdate: AbortController | undefined
let activeSavePromise: Promise<boolean> | null = null
let cloudContextVersion = 0
let savingHandoff: ActiveHandoff | null = null

// Compare the serialized edit, including original image hashes, in the same
// normalized form as the server. The server stamps updatedAt and sorts assets.
function savedContent(value: unknown) {
  const { document } = ZineDocumentParser.parse(value)
  return JSON.stringify({
    ...document,
    metadata: { ...document.metadata, updatedAt: undefined },
    assets: Object.keys(document.assets)
      .sort()
      .map((key) => document.assets[key]),
  })
}

const computeCoverSignature = (state: ZineState): string =>
  JSON.stringify({
    style: state.pageStyles['front-cover'],
    elements: getPageElements(state, 'front-cover'),
  })

const computeDocumentSignature = (state: ZineState): string =>
  JSON.stringify({
    title: state.documentMeta?.title ?? '',
    exportGuides: state.exportGuides,
    exportSafeMargins: state.exportSafeMargins,
    pageStyles: state.pageStyles,
    pageElementIds: state.pageElementIds,
    elements: state.elements,
  })

class CloudRequestError extends Error {
  constructor(
    readonly quota: 'images' | 'drafts' | null,
    readonly canUpgrade: boolean,
    readonly status: number,
    readonly resource: 'images' | 'drafts'
  ) {
    super(`Cloud save failed (${resource}, HTTP ${status})`)
  }

  static async fromResponse(response: Response, resource: 'images' | 'drafts') {
    const body = await response.json().catch(() => null)
    const quota =
      body?.code === 'E_ZINE_QUOTA_EXCEEDED'
        ? body.quota === 'images'
          ? 'images'
          : resource
        : null
    return new CloudRequestError(quota, body?.canUpgrade === true, response.status, resource)
  }
}

async function computeAssetHash(bytes: Uint8Array): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null
  try {
    return await sha256Hex(bytes)
  } catch {
    return null
  }
}

async function postLocalAsset(
  rawBytes: Uint8Array<ArrayBuffer>,
  activeUploadSession?: string
): Promise<UploadedAssetInfo> {
  const form = new FormData()
  form.append('file', new Blob([rawBytes]), 'image.png')
  if (cloudOwnerId) form.append('expectedUserId', String(cloudOwnerId))
  if (activeUploadSession) form.append('uploadSession', activeUploadSession)

  const response = await fetch('/zine-assets', {
    method: 'POST',
    signal: activeUpdate?.signal,
    credentials: 'same-origin',
    headers: buildJsonHeaders(),
    body: form,
  })
  if (!response.ok) throw await CloudRequestError.fromResponse(response, 'images')

  const { data } = (await response.json()) as {
    data: {
      sha256: string
      mimeType: ZineAssetRecord['mimeType']
      bytes: { raw: number }
      naturalWidth: number | null
      naturalHeight: number | null
    }
  }
  return {
    sha256: data.sha256,
    mimeType: data.mimeType,
    bytes: data.bytes.raw,
    ...(data.naturalWidth ? { naturalWidth: data.naturalWidth } : {}),
    ...(data.naturalHeight ? { naturalHeight: data.naturalHeight } : {}),
  }
}

function collectPendingAssetSrcs(snapshot: ZineState): string[] {
  const pending = new Set<string>()
  for (const pageId of PAGE_IDS) {
    for (const id of snapshot.pageElementIds[pageId] ?? []) {
      const src = getElementImageSrc(snapshot.elements[id])
      if (src === null || syncedSrcToAsset.has(src)) continue
      pending.add(src)
    }
  }
  return [...pending]
}

async function uploadPendingAssets(snapshot: ZineState, contextVersion: number): Promise<boolean> {
  const pendingSrcs = collectPendingAssetSrcs(snapshot)
  if (pendingSrcs.length === 0) return contextVersion === cloudContextVersion

  // Each editor can be saving the same image independently in another tab.
  const activeUploadSession = (uploadSession ??= globalThis.crypto?.randomUUID?.())
  const inFlightByHash = new Map<string, Promise<UploadedAssetInfo>>()
  let nextIndex = 0
  let hasError = false
  let firstError: unknown

  const runWorker = async () => {
    while (nextIndex < pendingSrcs.length) {
      if (hasError || contextVersion !== cloudContextVersion) return
      const src = pendingSrcs[nextIndex++]

      try {
        const rawBytes = await resolveBrowserAssetBytes(src, activeUpdate?.signal)
        if (hasError || contextVersion !== cloudContextVersion) return

        const hash = await computeAssetHash(rawBytes)
        if (hasError || contextVersion !== cloudContextVersion) return

        let uploadPromise = hash ? inFlightByHash.get(hash) : undefined
        if (!uploadPromise) {
          uploadPromise = postLocalAsset(rawBytes, activeUploadSession)
          if (hash) inFlightByHash.set(hash, uploadPromise)
        }

        const uploaded = await uploadPromise
        if (contextVersion !== cloudContextVersion) return
        syncedSrcToAsset.set(src, uploaded)
      } catch (error) {
        if (!hasError) {
          hasError = true
          firstError = error
        }
        return
      }
    }
  }

  const workerCount = Math.min(MAX_CONCURRENT_UPLOADS, pendingSrcs.length)
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()))

  if (contextVersion !== cloudContextVersion) return false
  if (hasError) throw firstError
  return true
}

function clearAutosaveTimer() {
  if (autosaveTimer === null || typeof window === 'undefined') return
  window.clearTimeout(autosaveTimer)
  autosaveTimer = null
}

function discardPendingHandoff() {
  const key = savingHandoff?.key
  if (!key) return
  savingHandoff = null
  hasPendingHandoff.value = false
  void clearPendingCloudDraft(false, key)
}

function resetCloudContext() {
  cloudContextVersion += 1
  cloudOwnerId = undefined
  needsVerification = false
  unconfirmedUpdate = null
  savingHandoff = null
  hasPendingHandoff.value = false
  isStartingHandoff.value = false
  clearAutosaveTimer()
  activeUpdate = undefined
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
  const page = usePage()
  const { trackZineEvent, trackZineException } = useZineAnalytics()

  const hasUnpublishedChanges = computed(
    () =>
      Boolean(cloudPublication.value?.isPubliclyReadable) &&
      cloudVersion.value > cloudPublication.value!.publishedVersion
  )

  function hydrateCloudZine(zine: Data.Zine.Variants['forEditor']) {
    resetCloudContext()
    cloudOwnerId = page.props.user?.id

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

    loadDocument(hydrateCloudDocument(zine))
    setSignedImageUrls(zine)
    void ensureZineFontsLoaded(Object.values(state.value.elements))

    cloudZineId.value = zine.id
    cloudVersion.value = zine.version
    cloudPublication.value = zine.publication ?? null
    conflictInfo.value = null
    failedSave.value = null
    lastSavedSignature = computeDocumentSignature(state.value)
    lastSavedCoverSignature = computeCoverSignature(state.value)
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
    if (!isCloudDraft.value || isSaving.value || conflictInfo.value || failedSave.value) return
    clearAutosaveTimer()
    if (computeDocumentSignature(state.value) === lastSavedSignature) {
      saveStatus.value = 'saved'
      return
    }
    saveStatus.value = 'dirty'
    if (!navigator.onLine) return
    if (typeof window !== 'undefined') {
      autosaveTimer = window.setTimeout(() => {
        autosaveTimer = null
        void saveToCloud({ silent: true })
      }, AUTOSAVE_DELAY_MS)
    }
  }

  async function buildCloudDocumentPayload(
    snapshot: ZineState,
    contextVersion: number
  ): Promise<ZineDocumentV1 | null> {
    const ready = await uploadPendingAssets(snapshot, contextVersion)
    if (!ready || contextVersion !== cloudContextVersion) return null

    const { document } = await buildZineDocumentFromState(
      snapshot,
      async (src, meta) => {
        const uploaded = syncedSrcToAsset.get(src)
        if (!uploaded) {
          throw new Error('Expected asset to be uploaded before serializing cloud document')
        }
        const fileName = sanitizeBasename(meta.fileName)
        return {
          id: uploaded.sha256,
          path: `assets/${uploaded.sha256}.${getCanonicalAssetExtension(uploaded.mimeType)}`,
          mimeType: uploaded.mimeType,
          bytes: uploaded.bytes,
          ...(uploaded.naturalWidth ? { naturalWidth: uploaded.naturalWidth } : {}),
          ...(uploaded.naturalHeight ? { naturalHeight: uploaded.naturalHeight } : {}),
          ...(fileName ? { fileName } : {}),
        }
      },
      { locale: locale.value }
    )
    return document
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

  async function connectionChanged(offline: boolean) {
    if (!isCloudDraft.value) return
    clearAutosaveTimer()
    needsVerification = true
    if (offline || privateTabLocked.value) {
      activeUpdate?.abort()
      return
    }
    const context = cloudContextVersion
    if (activeSavePromise) await activeSavePromise
    if (context !== cloudContextVersion) return
    if (failedSave.value?.asCopy || failedSave.value?.quota || conflictInfo.value) {
      // Recheck identity without replaying a creation or a rejected save.
      await verifyPrivateTab()
      return
    }
    await saveToCloud({ silent: true })
  }

  async function saveToCloud(
    options: { silent?: boolean; forceNew?: boolean; mode?: CloudSaveMode } = {}
  ): Promise<boolean> {
    const contextVersion = cloudContextVersion
    while (activeSavePromise) {
      const previousResult = await activeSavePromise
      if (contextVersion !== cloudContextVersion || !previousResult) return false
      if (!options.forceNew && computeDocumentSignature(state.value) === lastSavedSignature) {
        return true
      }
    }

    const asCopy = options.forceNew === true
    if (privateTabLocked.value) return false
    if (isCloudDraft.value && !navigator.onLine) {
      if (options.silent || asCopy) return false
      // Retry can probe the server even when the browser still reports offline.
      needsVerification = true
    }
    if (conflictInfo.value && !asCopy) return false

    clearAutosaveTimer()
    const mode: CloudSaveMode =
      options.mode ?? (asCopy ? 'copy' : options.silent ? 'auto' : 'manual')
    if (mode !== 'auto' && !savingHandoff) trackZineEvent('zine_cloud_save_requested', { mode })

    const run = async (): Promise<boolean> => {
      if (isCloudDraft.value) activeUpdate = new AbortController()
      const signal = activeUpdate?.signal
      const retryingFailedHandoff = failedSave.value !== null
      isSaving.value = true
      saveStatus.value = 'saving'
      failedSave.value = null

      let releaseImages: (() => void) | undefined
      try {
        if (cloudZineId.value && needsVerification && asCopy) {
          // A copy needs the original owner, even if the original was deleted elsewhere.
          const session = await verifyPrivateTab(signal)
          if (contextVersion !== cloudContextVersion) return false
          signal?.throwIfAborted()
          if (session?.error) throw await CloudRequestError.fromResponse(session.error, 'drafts')
          if (!session?.userId || session.userId !== cloudOwnerId) {
            throw new Error('Cannot verify cloud owner')
          }
        } else if (cloudZineId.value && needsVerification) {
          // flow-allow frontend.md: use the same AbortSignal for uncached verification, asset uploads and the guarded PATCH.
          const response = await fetch(client.urlFor('zines.show', { id: cloudZineId.value }), {
            headers: buildJsonHeaders(),
            cache: 'no-store',
            signal,
          })
          if (!response.ok) throw await CloudRequestError.fromResponse(response, 'drafts')
          const { data } = (await response.json()) as { data: Data.Zine.Variants['forRecovery'] }
          if (contextVersion !== cloudContextVersion) return false
          signal?.throwIfAborted()
          if (data.id !== cloudZineId.value) throw new Error('Unexpected cloud fanzine')
          needsVerification = false
          // Undo can return the canvas to the old signature even though the
          // dropped PATCH committed. Establish the base before checking the canvas.
          if (
            unconfirmedUpdate &&
            data.version === cloudVersion.value + 1 &&
            savedContent(data.document) === savedContent(unconfirmedUpdate.document)
          ) {
            cloudVersion.value = data.version
            lastSavedSignature = unconfirmedUpdate.signature
            lastSavedCoverSignature = unconfirmedUpdate.coverSignature
            unconfirmedUpdate = null
          }
          if (data.version !== cloudVersion.value) {
            conflictInfo.value = { currentVersion: data.version, updatedAt: data.updatedAt }
            saveStatus.value = 'conflict'
            return false
          }
          // A delayed PATCH may still reach the unchanged base. Save Undo with
          // the original version guard so the delayed write cannot overwrite it.
          if (!unconfirmedUpdate && computeDocumentSignature(state.value) === lastSavedSignature) {
            saveStatus.value = 'saved'
            return true
          }
        }

        const snapshot = { ...state.value, ...captureSnapshot() }
        releaseImages = retainSnapshotObjectUrls(snapshot)
        let snapshotSig = computeDocumentSignature(snapshot)
        let coverSig = computeCoverSignature(snapshot)
        const creatingNew = asCopy || cloudZineId.value === null
        const targetZineId = cloudZineId.value
        const expectedVersion = cloudVersion.value
        const needsCover = creatingNew || coverSig !== lastSavedCoverSignature

        if (creatingNew && savingHandoff?.key && retryingFailedHandoff) {
          await updatePendingCloudDraft(savingHandoff.key, {
            userId: savingHandoff.userId,
            status: 'uploading',
          })
          if (contextVersion !== cloudContextVersion) return false
        }

        const doc = await buildCloudDocumentPayload(snapshot, contextVersion)
        if (!doc || contextVersion !== cloudContextVersion) return false
        const preview = needsCover ? await renderCoverPreview(snapshot) : null
        if (contextVersion !== cloudContextVersion) return false

        signal?.throwIfAborted()
        const form = new FormData()
        if (asCopy && cloudOwnerId) form.append('expectedUserId', String(cloudOwnerId))
        if (uploadSession) form.append('uploadSession', uploadSession)
        if (creatingNew && savingHandoff?.key) form.append('handoffKey', savingHandoff.key)
        form.append('title', doc.metadata.title)
        if (doc.metadata.locale) form.append('locale', doc.metadata.locale)
        form.append('document', JSON.stringify(doc))
        if (!creatingNew) form.append('expectedVersion', String(expectedVersion))
        if (preview) {
          const ext = preview.mimeType === 'image/png' ? 'png' : 'webp'
          form.append(
            'cover',
            new Blob([preview.bytes], { type: preview.mimeType }),
            `cover.${ext}`
          )
        }

        if (!creatingNew) {
          unconfirmedUpdate = { document: doc, signature: snapshotSig, coverSignature: coverSig }
        }
        const response = await fetch(creatingNew ? '/zines' : `/zines/${targetZineId}`, {
          method: creatingNew ? 'POST' : 'PATCH',
          signal,
          credentials: 'same-origin',
          headers: buildJsonHeaders(),
          body: form,
        })
        if (contextVersion !== cloudContextVersion) return false

        if (!creatingNew && response.status >= 400 && response.status < 500)
          unconfirmedUpdate = null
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
        if (!response.ok) throw await CloudRequestError.fromResponse(response, 'drafts')

        const json = (await response.json()) as { data: Data.Zine.Variants['forSaveResult'] }
        if (contextVersion !== cloudContextVersion) return false

        unconfirmedUpdate = null
        const handoff = savingHandoff
        const reusedExistingHandoff = creatingNew && json.data.created === false
        if (handoff) {
          savingHandoff = null
          hasPendingHandoff.value = false
          void clearPendingCloudDraft(false, handoff.key)
          if (handoff.guestRevision) {
            void writeLocalDraft('guest', handoff.guestRevision).catch(() => {})
          }
        }

        cloudOwnerId ??= page.props.user?.id
        cloudZineId.value = json.data.id
        if (creatingNew) {
          needsVerification = false
          cloudPublication.value = null
          updateBrowserUrlToDraft(json.data.id)
        }

        if (reusedExistingHandoff && json.data.version > 1) {
          cloudVersion.value = 1
          lastSavedSignature = handoff?.initialSignature ?? ''
          lastSavedCoverSignature = handoff?.initialCoverSignature ?? ''
          conflictInfo.value = {
            currentVersion: json.data.version,
            updatedAt: json.data.updatedAt.raw ?? new Date().toISOString(),
          }
          trackZineEvent('zine_cloud_save_failed', { mode, reason: 'conflict' })
          saveStatus.value = 'conflict'
          return false
        }

        if (creatingNew || mode !== 'auto') {
          trackZineEvent('zine_cloud_save_succeeded', {
            mode,
            created: creatingNew,
            handoff: Boolean(handoff),
          })
        }
        cloudVersion.value = json.data.version

        let rewroteSnapshotAssets = false
        const savedAssetIds = new Set(Object.keys(doc.assets))
        if (savedAssetIds.size > 0) {
          const rewriteUrl = (src: string) => rewriteCloudAssetUrl(src, json.data.id, savedAssetIds)
          rewriteImageSrcs(rewriteUrl)
          const replacedInSnapshot = rewriteElementsImageSrcs(snapshot.elements, rewriteUrl)
          rewriteSyncedAssetUrls(syncedSrcToAsset, rewriteUrl)
          if (replacedInSnapshot.size > 0) {
            rewroteSnapshotAssets = true
            snapshotSig = computeDocumentSignature(snapshot)
            coverSig = computeCoverSignature(snapshot)
          }
        }

        conflictInfo.value = null
        lastSavedSignature = reusedExistingHandoff
          ? (handoff?.initialSignature ?? snapshotSig)
          : snapshotSig
        if (reusedExistingHandoff) {
          lastSavedCoverSignature = handoff?.initialCoverSignature ?? coverSig
        } else if (needsCover || rewroteSnapshotAssets) {
          lastSavedCoverSignature = coverSig
        }

        const editedDuringSave = computeDocumentSignature(state.value) !== lastSavedSignature
        saveStatus.value = editedDuringSave ? 'dirty' : 'saved'
        if (!options.silent && !editedDuringSave) {
          toast.add({ title: creatingNew ? t('zines.toast.savedNew') : t('zines.toast.saved') })
        }
        return true
      } catch (error) {
        if (contextVersion !== cloudContextVersion) return false
        const quota = error instanceof CloudRequestError ? error.quota : null
        const canUpgrade = error instanceof CloudRequestError && error.canUpgrade
        const nextFailure: PendingCloudDraftFailure = { quota, canUpgrade, asCopy }
        // Persist server/quota failures before showing recovery UI so fast reloads
        // do not race ahead of IDB and re-trigger automatic uploads.
        if (savingHandoff?.key && error instanceof CloudRequestError) {
          await updatePendingCloudDraft(savingHandoff.key, {
            userId: savingHandoff.userId,
            status: 'failed',
            failedSave: nextFailure,
          })
          if (contextVersion !== cloudContextVersion) return false
        }
        if (isCloudDraft.value) needsVerification = true
        if (
          isCloudDraft.value &&
          error instanceof CloudRequestError &&
          [403, 404].includes(error.status)
        ) {
          await verifyPrivateTab()
          if (contextVersion !== cloudContextVersion) return false
        }
        failedSave.value = {
          ...nextFailure,
          expired:
            isCloudDraft.value &&
            error instanceof CloudRequestError &&
            [401, 419].includes(error.status),
        }
        trackZineEvent('zine_cloud_save_failed', { mode, reason: quota ? 'quota' : 'other' })
        if (quota) {
          trackZineEvent('quota_reached', { quota, can_upgrade: canUpgrade })
        } else if (!signal?.aborted && !failedSave.value.expired) {
          trackZineException(error, {
            error_source: 'cloud_save',
            mode,
            ...(error instanceof CloudRequestError
              ? { status_code: error.status, resource: error.resource }
              : {}),
          })
        }
        saveStatus.value = 'error'
        return false
      } finally {
        releaseImages?.()
        if (contextVersion === cloudContextVersion) {
          isSaving.value = false
          activeUpdate = undefined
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
        const snapshot = { ...state.value, ...captureSnapshot() }
        const packed = await packZineStateToBytes(snapshot, { locale: locale.value }).finally(
          retainSnapshotObjectUrls(snapshot)
        )
        const revision = await savedRevision()
        if (contextVersion !== cloudContextVersion) return
        await savePendingCloudDraft(packed.bytes, intent, revision)
      } else {
        await clearPendingCloudDraft()
      }

      if (contextVersion !== cloudContextVersion) return
      trackZineEvent('sign_in_started', { intent })
      const stopHandoff = () => {
        isStartingHandoff.value = false
      }
      inertiaRouter.post(
        { route: 'social_auth.redirect', routeParams: { provider: 'google' } },
        { next: 'editor', locale: locale.value },
        { onFinish: stopHandoff, onCancel: stopHandoff }
      )
    } catch (error) {
      isStartingHandoff.value = false
      trackZineException(error, { error_source: 'guest_handoff_prepare', intent })
      toast.add({ color: 'error', title: t('zines.errors.handoffFailed') })
    }
  }

  async function consumePendingHandoff(options: {
    editorSignIn: boolean
    userId?: number
  }): Promise<ConsumedHandoff | null> {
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

    if (pending.intent === 'remix' || pending.intent === 'owner_remix') {
      if (hasDraft.value && !window.confirm(t('zines.local.remix'))) {
        await clearPendingCloudDraft(false, pending.key)
        return null
      }

      try {
        const hydrated = await hydrateUnpackedFanzineInBrowser(
          await unpackFanzineArchive(pending.bytes)
        )
        if (contextVersion !== cloudContextVersion) return null
        loadDocument(hydrated)
        void ensureZineFontsLoaded(Object.values(state.value.elements))
        await clearPendingCloudDraft(false, pending.key)
        toast.add({ title: t('reader.remixLoaded') })
        return { kind: 'remix', intent: pending.intent }
      } catch (error) {
        trackZineException(error, { error_source: 'guest_handoff_consume', intent: pending.intent })
        await clearPendingCloudDraft(false, pending.key)
        return null
      }
    }

    if (!options.userId) return null

    const sameUser = pending.userId === options.userId
    const canClaimFresh = options.editorSignIn && (pending.userId === undefined || sameUser)
    const canResumeReload =
      !options.editorSignIn &&
      sameUser &&
      (pending.status === 'uploading' || pending.status === 'failed')
    if (!canClaimFresh && !canResumeReload) return null

    const restoreFailed = !options.editorSignIn && pending.status === 'failed'

    try {
      const hydrated = await hydrateUnpackedFanzineInBrowser(
        await unpackFanzineArchive(pending.bytes)
      )
      if (contextVersion !== cloudContextVersion) return null

      if (!restoreFailed && pending.key && (!sameUser || pending.status !== 'uploading')) {
        await updatePendingCloudDraft(pending.key, {
          userId: options.userId,
          status: 'uploading',
        })
        if (contextVersion !== cloudContextVersion) return null
      }

      loadDocument(hydrated)
      void ensureZineFontsLoaded(Object.values(state.value.elements))

      savingHandoff = {
        key: pending.key,
        guestRevision: pending.guestRevision,
        userId: options.userId,
        initialSignature: computeDocumentSignature(state.value),
        initialCoverSignature: computeCoverSignature(state.value),
      }
      hasPendingHandoff.value = true

      if (restoreFailed) {
        failedSave.value = pending.failedSave ?? { quota: null, canUpgrade: false, asCopy: true }
        saveStatus.value = 'error'
        return { kind: 'cloud', intent: pending.intent, savePromise: null }
      }

      const savePromise = saveToCloud({ forceNew: true })
      return { kind: 'cloud', intent: pending.intent, savePromise }
    } catch (error) {
      trackZineException(error, { error_source: 'guest_handoff_consume', intent: pending.intent })
      await clearPendingCloudDraft(false, pending.key)
      return null
    }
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
    hasPendingHandoff,
    hydrateCloudZine,
    resetCloudContext,
    setTitle,
    markDirtyAndScheduleAutosave,
    connectionChanged,
    saveToCloud,
    prepareGuestSignInHandoff,
    consumePendingHandoff,
    discardPendingHandoff,
    setPublication: (pub: Data.ZinePublication | null) => {
      cloudPublication.value = pub
    },
  }
}
