import { computed, ref } from 'vue'
import { usePage } from '@inertiajs/vue3'
import { client } from '~/client'
import { ZineDocumentParser } from '../../shared/fanzine/document.js'
import { useRouter } from '@adonisjs/inertia/vue'
import type { Data } from '@generated/data'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import { useI18n } from '~/composables/use_i18n'
import {
  beforeTextFit,
  registerZineSessionReset,
  retainSnapshotObjectUrls,
  useZineStore,
} from '~/composables/use_zine_store'
import { useZineToast } from '~/composables/use_zine_toast'
import { useZineEditorView } from '~/composables/use_zine_editor_view'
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
  loadHandoffAndClaimRemix,
  savePendingCloudDraft,
  updatePendingCloudDraft,
  type EditorIntent,
  type PendingCloudDraftFailure,
} from '~/utils/cloud_handoff_idb'
import {
  exportErrorKey,
  hydrateUnpackedFanzineInBrowser,
  validateEditableArchive,
  packZineStateToBytes,
  renderCoverPreview,
  resolveBrowserAssetBytes,
} from '~/utils/fanzine_browser'
import {
  FanzineFileError,
  buildZineDocumentFromState,
  getCanonicalAssetExtension,
  sanitizeBasename,
  unpackFanzineArchive,
} from '~/utils/fanzine_format'
import { takeRemix, type Remix } from '~/utils/remix'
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
  | { kind: 'cancelled' }
  | { kind: 'remixFailed' }
  | { kind: 'remix'; intent: Remix['intent'] }
  | { kind: 'cloud'; intent: EditorIntent }

type ActiveHandoff = {
  key: string
  guestRevision?: number
  userId: number
}

type SaveResult = Data.Zine.Variants['forSaveResult']
type Creation = {
  key: string
  userId: number
  submitted?: string
  attached: boolean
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
const cloudPublication = ref<Data.ZinePublication.Variants['forSharing'] | null>(null)
const saveStatus = ref<CloudSaveStatus>('idle')
const previewSignature = ref<string>()
const failedSave = ref<(PendingCloudDraftFailure & { expired?: boolean }) | null>(null)
const conflictInfo = ref<CloudConflictInfo | null>(null)
const isSaving = ref(false)
const isStartingHandoff = ref(false)
const failedPreparation = ref<EditorIntent | null>(null)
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
let creation: Creation | null = null

// Compare the same normalized fields as the server. Page image references contain
// the verified hashes. Timestamps and the server's asset metadata can change on replay.
function savedContent(input: NonNullable<SaveResult['document']>) {
  const { metadata, print, pages } = ZineDocumentParser.parse(input).document
  return JSON.stringify([metadata.title, metadata.locale, print, pages])
}

async function lookupCreation(
  { key, userId }: Creation,
  signal?: AbortSignal
): Promise<SaveResult | null> {
  // flow-allow frontend.md: use fetch for an uncached 204 check that must reject redirects to login.
  const response = await fetch(
    client.urlFor('zine_creations.show', { key }, { qs: { expectedUserId: userId } }),
    {
      headers: buildJsonHeaders(),
      cache: 'no-store',
      redirect: 'error',
      signal,
    }
  )
  if (response.status === 204) return null
  if (!response.ok) throw await CloudRequestError.fromResponse(response, 'drafts')
  const { data } = (await response.json()) as { data: SaveResult }
  if (!data.document || data.created !== false) throw new Error('Invalid cloud creation response')
  return data
}

const computeCoverSignature = (state: ZineState): string =>
  JSON.stringify({
    style: state.pageStyles['front-cover'],
    elements: getPageElements(state, 'front-cover'),
  })

const computeDocumentSignature = (state: ZineState, preview = false): string =>
  JSON.stringify({
    title: state.documentMeta?.title ?? '',
    exportGuides: state.exportGuides,
    exportSafeMargins: state.exportSafeMargins,
    pageStyles: state.pageStyles,
    pageElementIds: state.pageElementIds,
    elements: preview ? Object.values(state.elements).map(beforeTextFit) : state.elements,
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
  userId: number,
  activeUploadSession?: string
): Promise<UploadedAssetInfo> {
  const form = new FormData()
  form.append('expectedUserId', String(userId))
  form.append('file', new Blob([rawBytes]), 'image.png')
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

async function uploadPendingAssets(
  snapshot: ZineState,
  contextVersion: number,
  userId: number
): Promise<boolean> {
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
          uploadPromise = postLocalAsset(rawBytes, userId, activeUploadSession)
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

function finishHandoff() {
  const guestRevision = savingHandoff?.guestRevision
  discardPendingHandoff()
  // The earlier browser draft may have changed in another tab. The revision
  // check only protects cleanup, never the handoff or the cloud save.
  if (guestRevision) void writeLocalDraft('guest', guestRevision).catch(() => {})
}

function resetCloudContext() {
  cloudContextVersion += 1
  previewSignature.value = undefined
  cloudOwnerId = undefined
  needsVerification = false
  unconfirmedUpdate = null
  creation = null
  savingHandoff = null
  hasPendingHandoff.value = false
  isStartingHandoff.value = false
  failedPreparation.value = null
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
  const { isEditingText } = useZineEditorView()
  const {
    state,
    hasProject,
    hasPendingImages,
    loadDocument,
    captureSnapshot,
    rewriteImageSrcs,
    revokeSnapshotObjectUrls,
  } = useZineStore()
  const page = usePage()
  const editorUserId = page.props.user?.id
  const { t, locale, currentLocale } = useI18n()
  const toast = useZineToast()
  const inertiaRouter = useRouter()
  const { trackZineEvent, trackZineException } = useZineAnalytics()

  const hasUnpublishedChanges = computed(
    () =>
      Boolean(cloudPublication.value?.isPubliclyReadable) &&
      cloudVersion.value > cloudPublication.value!.publishedVersion
  )

  function hydrateCloudZine(zine: Data.Zine.Variants['forEditor']) {
    resetCloudContext()
    cloudOwnerId = editorUserId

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

  function startCloudPreview() {
    if (!editorUserId || isCloudDraft.value) return
    previewSignature.value = computeDocumentSignature(state.value, true)
  }

  // Whole-project Undo must reuse the key even when the server committed
  // the first save but the response never reached this tab.
  function captureFirstSave() {
    const preview = previewSignature.value
    const attempt = creation
    const failure = failedSave.value
    const assets = new Map(syncedSrcToAsset)
    return () => {
      previewSignature.value = preview
      if (!attempt) return
      creation = attempt
      uploadSession = attempt.key
      for (const [src, asset] of assets) syncedSrcToAsset.set(src, asset)
      failedSave.value = failure ?? { quota: null, canUpgrade: false, asCopy: false }
      saveStatus.value = 'error'
    }
  }

  function workInFileOnly() {
    if (previewSignature.value === undefined) return
    clearAutosaveTimer()
    previewSignature.value = undefined
    saveStatus.value = 'idle'
  }

  function markDirtyAndScheduleAutosave() {
    if (isSaving.value || conflictInfo.value || failedSave.value) return
    clearAutosaveTimer()
    if (!isCloudDraft.value) {
      if (previewSignature.value === undefined) return
      if (computeDocumentSignature(state.value, true) === previewSignature.value) {
        saveStatus.value = 'idle'
        return
      }
    } else if (computeDocumentSignature(state.value) === lastSavedSignature) {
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
    contextVersion: number,
    userId: number
  ): Promise<ZineDocumentV1 | null> {
    const ready = await uploadPendingAssets(snapshot, contextVersion, userId)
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

  function detachCloudDraft() {
    discardPendingHandoff()
    resetCloudContext()
    const editor = currentLocale.value?.isDefault
      ? client.urlFor('editor')
      : client.urlFor('localized.editor', { locale: locale.value })
    window.history.replaceState({}, '', editor)
  }

  function updateBrowserUrlToDraft(zineId: number) {
    if (typeof window === 'undefined') return
    const targetPath = currentLocale.value?.isDefault
      ? `/zines/${zineId}/edit`
      : `/${locale.value}/zines/${zineId}/edit`
    if (window.location.pathname === targetPath) return
    // Clear Inertia's /editor history payload so browser Back fetches the saved draft from the server.
    window.history.replaceState({ refreshCloudDraft: true }, '', targetPath)
  }

  async function connectionChanged(offline: boolean) {
    clearAutosaveTimer()
    if (!isCloudDraft.value) {
      // Reconnecting may resume an edit, but cannot select a destination.
      if (!offline && previewSignature.value !== undefined) markDirtyAndScheduleAutosave()
      return
    }
    needsVerification = true
    if (offline || privateTabLocked.value) {
      activeUpdate?.abort()
      return
    }
    const context = cloudContextVersion
    if (activeSavePromise) await activeSavePromise
    if (context !== cloudContextVersion) return
    if (
      (savingHandoff && failedSave.value) ||
      failedSave.value?.asCopy ||
      failedSave.value?.quota ||
      conflictInfo.value
    ) {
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
    // The canvas contains placeholder text until the inline editor commits.
    if (
      previewSignature.value !== undefined &&
      options.silent &&
      !options.mode &&
      (!navigator.onLine || isEditingText.value)
    )
      return false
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
      previewSignature.value = undefined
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
            creation = null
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
        const ownerId = cloudOwnerId ?? editorUserId
        if (!ownerId) throw new Error('Missing cloud editor account')
        if (creatingNew && (!creation || creation.attached)) {
          // flow-allow cryptography.md: browser UUIDs must be available before the first network request.
          const key = (targetZineId === null && savingHandoff?.key) || crypto.randomUUID()
          creation = { key, userId: savingHandoff?.userId ?? ownerId, attached: false }
          // A conflicting save may already have reserved the copy's cached images.
          uploadSession ??= key
        }
        // Saving to the original abandons a failed copy. A follow-up PATCH
        // still belongs to the creation until it confirms the latest edits.
        if (!creatingNew && !creation?.attached) creation = null
        const attempt = creatingNew ? creation : null

        const committed = attempt ? await lookupCreation(attempt, signal) : null
        if (contextVersion !== cloudContextVersion) return false
        signal?.throwIfAborted()
        const priorContent = attempt?.submitted
        // New images belong in the version-checked follow-up, never in a stale retry.
        const deferUploads =
          committed && priorContent && collectPendingAssetSrcs(snapshot).length > 0
        const doc = deferUploads
          ? null
          : await buildCloudDocumentPayload(snapshot, contextVersion, attempt?.userId ?? ownerId)
        if (contextVersion !== cloudContextVersion) return false

        let result = committed
        // On a Google reload we have no in-memory upload map. Replay the keyed
        // request to claim the restored snapshot's image reservations.
        if (!result || !priorContent) {
          if (!doc) return false
          const preview = needsCover ? await renderCoverPreview(snapshot) : null
          if (contextVersion !== cloudContextVersion) return false

          signal?.throwIfAborted()
          const form = new FormData()
          if (uploadSession) form.append('uploadSession', uploadSession)
          if (attempt) {
            form.append('expectedUserId', String(attempt.userId))
            form.append('handoffKey', attempt.key)
            attempt.submitted = savedContent(doc)
          }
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

          if (!creatingNew && response.status >= 400 && response.status < 500) {
            unconfirmedUpdate = null
          }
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

          const json = (await response.json()) as { data: SaveResult }
          if (contextVersion !== cloudContextVersion) return false
          result = json.data
        }

        unconfirmedUpdate = null
        const replay = result.created === false
        if (replay && !result.document) throw new Error('Missing committed cloud document')
        const remoteContent = result.document && savedContent(result.document)
        const matchesSnapshot = !replay || (doc && savedContent(doc) === remoteContent)
        if (attempt) {
          attempt.attached = true
          cloudOwnerId = attempt.userId
          needsVerification = false
          cloudZineId.value = result.id
          cloudPublication.value = result.publication ?? null
          updateBrowserUrlToDraft(result.id)
        }

        if (!matchesSnapshot && (result.version !== 1 || remoteContent !== priorContent)) {
          conflictInfo.value = {
            currentVersion: result.version,
            updatedAt: result.updatedAt.raw ?? new Date().toISOString(),
          }
          trackZineEvent('zine_cloud_save_failed', { mode, reason: 'conflict' })
          saveStatus.value = 'conflict'
          return false
        }

        if (creatingNew || mode !== 'auto') {
          trackZineEvent('zine_cloud_save_succeeded', {
            mode,
            created: creatingNew,
            handoff: Boolean(savingHandoff),
          })
        }
        cloudVersion.value = result.version

        let rewroteSnapshotAssets = false
        const savedAssetIds = new Set(Object.keys(result.document?.assets ?? doc!.assets))
        if (savedAssetIds.size > 0) {
          const rewriteUrl = (src: string) => rewriteCloudAssetUrl(src, result.id, savedAssetIds)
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
        lastSavedSignature = matchesSnapshot ? snapshotSig : ''
        if (!matchesSnapshot || needsCover || rewroteSnapshotAssets) {
          lastSavedCoverSignature = matchesSnapshot ? coverSig : ''
        }

        const editedDuringSave = computeDocumentSignature(state.value) !== lastSavedSignature
        if (!editedDuringSave) creation = null
        saveStatus.value = editedDuringSave ? 'dirty' : 'saved'
        if (!options.silent && !editedDuringSave) {
          toast.add({ title: creatingNew ? t('zines.toast.savedNew') : t('zines.toast.saved') })
        }
        return true
      } catch (error) {
        if (contextVersion !== cloudContextVersion) return false
        const quota = error instanceof CloudRequestError ? error.quota : null
        const canUpgrade = error instanceof CloudRequestError && error.canUpgrade
        const accountChanged = Boolean(
          creation && error instanceof CloudRequestError && [401, 403].includes(error.status)
        )
        const nextFailure: PendingCloudDraftFailure = { quota, canUpgrade, asCopy, accountChanged }
        // A dropped response is also a known failure. Even during a manual
        // retry, reload must not start another upload.
        if (savingHandoff?.key) {
          await updatePendingCloudDraft(savingHandoff.key, {
            userId: savingHandoff.userId,
            status: 'failed',
            failedSave: nextFailure,
          }).catch(() => false)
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
      !isEditingText.value &&
      computeDocumentSignature(state.value) !== lastSavedSignature &&
      saveStatus.value !== 'conflict'
    ) {
      return saveToCloud({ silent: options.silent })
    }
    return ok
  }

  async function prepareGuestSignInHandoff(
    intent: EditorIntent,
    savedGuestRevision: () => number | undefined
  ) {
    if (typeof window === 'undefined' || isStartingHandoff.value) return
    if (hasPendingImages.value) {
      toast.add({ color: 'warning', title: t('editor.file.errors.imagesLoading') })
      return
    }
    const contextVersion = cloudContextVersion
    failedPreparation.value = null
    isStartingHandoff.value = true
    trackZineEvent('zine_cloud_save_requested', { intent, mode: 'guest' })

    try {
      const snapshot = { ...state.value, ...captureSnapshot() }
      const packed = await packZineStateToBytes(snapshot, { locale: locale.value }).finally(
        retainSnapshotObjectUrls(snapshot)
      )
      if (contextVersion !== cloudContextVersion) return
      const handoffKey = await savePendingCloudDraft(packed.bytes, intent, savedGuestRevision())
      if (contextVersion !== cloudContextVersion) return
      trackZineEvent('sign_in_started', { intent })
      const stopHandoff = () => {
        isStartingHandoff.value = false
      }
      inertiaRouter.post(
        { route: 'social_auth.redirect', routeParams: { provider: 'google' } },
        { next: 'editor', locale: locale.value, handoffKey },
        { onFinish: stopHandoff, onCancel: stopHandoff }
      )
    } catch (error) {
      if (contextVersion !== cloudContextVersion) return
      isStartingHandoff.value = false
      failedPreparation.value = intent
      trackZineException(error, { error_source: 'guest_handoff_prepare', intent })
      if (error instanceof FanzineFileError) {
        toast.add({ color: 'error', title: t(exportErrorKey(error)) })
      }
    }
  }

  async function openRemix({ bytes, intent }: Remix): Promise<ConsumedHandoff | null> {
    if (hasProject.value && !window.confirm(t('zines.local.remix'))) return null

    const contextVersion = cloudContextVersion
    try {
      const hydrated = await hydrateUnpackedFanzineInBrowser(await unpackFanzineArchive(bytes))
      if (contextVersion !== cloudContextVersion) {
        revokeSnapshotObjectUrls(hydrated)
        return null
      }
      loadDocument(hydrated)
      void ensureZineFontsLoaded(Object.values(state.value.elements))
      toast.add({ title: t('reader.remixLoaded') })
      return { kind: 'remix', intent }
    } catch (error) {
      trackZineException(error, { error_source: 'guest_handoff_consume', intent })
      return { kind: 'remixFailed' }
    }
  }

  async function consumePendingHandoff(options: {
    editorSignIn: Data.FlashMessages['editorSignIn']
    remix: boolean
    userId?: number
  }): Promise<ConsumedHandoff | null> {
    const contextVersion = cloudContextVersion
    if (options.remix) {
      const remix = takeRemix(page.props)
      return remix ? openRemix(remix) : { kind: 'remixFailed' }
    }

    const signIn = options.editorSignIn
    const returning = signIn === true ? { key: undefined, userId: options.userId } : signIn
    const pending = await loadHandoffAndClaimRemix(options.userId, returning).catch(() => null)
    if (contextVersion !== cloudContextVersion) return null
    if (pending === 'expired') {
      toast.add({ color: 'warning', title: t('zines.errors.handoffExpired') })
      return null
    }
    if (!pending) {
      if (returning) toast.add({ color: 'warning', title: t('zines.errors.handoffUnavailable') })
      return null
    }

    // A previous reader could pack a private preview without recording the owner.
    // Only the reader can check access again after an account change.
    if (pending.intent === 'owner_remix' && !pending.userId) return { kind: 'remixFailed' }

    // The old fixed key has no originating tab or account. Never auto-upload it.
    if (pending.legacy) {
      if (!window.confirm(t('zines.local.legacy'))) return null
      try {
        await validateEditableArchive(pending.bytes)
        if (contextVersion !== cloudContextVersion) return null
        triggerBlobDownload(
          new Blob([pending.bytes], { type: 'application/vnd.fanzines+zip' }),
          'recovery.fanzine'
        )
        // A canceled download must leave this recovery copy available until expiry.
        toast.add({
          title: t('editor.file.exportSuccess'),
          description: t('zines.local.checkDownload'),
          duration: 0,
          actions: [
            {
              label: t('editor.file.leave.confirm'),
              onClick: () => clearPendingCloudDraft(true),
            },
          ],
        })
      } catch (error) {
        toast.add({
          color: 'error',
          title: t('editor.file.errors.exportTitle'),
          description: t(exportErrorKey(error)),
        })
      }
      return null
    }

    if (pending.intent === 'remix' || pending.intent === 'owner_remix') {
      return openRemix({ bytes: pending.bytes, intent: pending.intent })
    }

    if (!pending.key) return null
    const sameUser = options.userId !== undefined && pending.userId === options.userId
    if (returning) {
      // Only a snapshot from the previous editor may use an unkeyed callback.
      if (!returning.key && pending.status === 'signing-in') return null
      if (pending.userId !== undefined || (returning.userId ?? undefined) !== options.userId)
        return null
    } else if (!sameUser || (pending.status !== 'uploading' && pending.status !== 'failed')) {
      return null
    }
    const restoreFailed = pending.status === 'failed'

    try {
      const hydrated = await hydrateUnpackedFanzineInBrowser(
        await unpackFanzineArchive(pending.bytes)
      )
      if (contextVersion !== cloudContextVersion) return null

      if (returning && options.userId) {
        const claimed = await updatePendingCloudDraft(pending.key, {
          userId: options.userId,
          status: 'uploading',
        })
        if (contextVersion !== cloudContextVersion) return null
        if (!claimed) {
          toast.add({ color: 'warning', title: t('zines.errors.handoffUnavailable') })
          return null
        }
      }

      loadDocument(hydrated)
      void ensureZineFontsLoaded(Object.values(state.value.elements))
      if (!options.userId) {
        await clearPendingCloudDraft(false, pending.key)
        return { kind: 'cancelled' }
      }

      savingHandoff = {
        key: pending.key,
        userId: options.userId,
        guestRevision: pending.guestRevision,
      }
      hasPendingHandoff.value = true

      if (restoreFailed) {
        failedSave.value = pending.failedSave ?? { quota: null, canUpgrade: false, asCopy: true }
        saveStatus.value = 'error'
      }
      return { kind: 'cloud', intent: pending.intent }
    } catch (error) {
      trackZineException(error, { error_source: 'guest_handoff_consume', intent: pending.intent })
      toast.add({ color: 'error', title: t('zines.errors.handoffUnavailable') })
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
    failedPreparation,
    hasPendingHandoff,
    hydrateCloudZine,
    detachCloudDraft,
    resetCloudContext,
    setTitle,
    startCloudPreview,
    captureFirstSave,
    workInFileOnly,
    isCloudPreview: computed(() => previewSignature.value !== undefined),
    markDirtyAndScheduleAutosave,
    connectionChanged,
    saveToCloud,
    prepareGuestSignInHandoff,
    consumePendingHandoff,
    discardPendingHandoff,
    finishHandoff,
    setPublication: (pub: Data.ZinePublication.Variants['forSharing'] | null) => {
      cloudPublication.value = pub
    },
  }
}
