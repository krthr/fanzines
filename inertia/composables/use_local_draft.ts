import { computed, onBeforeUnmount, ref } from 'vue'
import { usePage } from '@inertiajs/vue3'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import { retainSnapshotObjectUrls, useZineStore } from '~/composables/use_zine_store'
import { draftOwner, canAccessDraft } from '~/utils/draft_session'
import { ensureZineFontsLoaded } from '~/utils/zine_fonts'
import {
  type DraftImages,
  collectImages,
  LocalDraftConflict,
  readLocalDraft,
  restoreImages,
  writeLocalDraft,
} from '~/utils/local_draft_idb'

type LocalStatus = 'idle' | 'saving' | 'saved' | 'unavailable' | 'error' | 'conflict'
type TextEdit = { id: string; text: string; height: number }

export function useLocalDraft(pendingText: () => TextEdit | undefined) {
  const page = usePage()
  const owner = draftOwner(page.props.user?.id)
  const { state, hasDraft, captureSnapshot, restoreProject } = useZineStore()
  const { trackZineException } = useZineAnalytics()
  const status = ref<LocalStatus>('idle')
  const dirty = ref(false)
  const active = ref(false)
  const hasUnsavedLocalChanges = computed(() => active.value && dirty.value)
  let revision: number | undefined
  let images: DraftImages = new Map()
  let queued = false
  let writing: Promise<void> | undefined
  let disposed = false
  let reportedWriteError = false

  onBeforeUnmount(() => {
    disposed = true
    active.value = false
  })

  async function recover() {
    try {
      const record = await readLocalDraft(owner)
      if (disposed || owner !== draftOwner(page.props.user?.id)) return
      if (!canAccessDraft(owner)) throw new Error('Draft account changed')
      revision = record.revision
      if (!record.snapshot) return
      images = restoreImages(record.snapshot, record.images)
      restoreProject(record.snapshot)
      void ensureZineFontsLoaded(Object.values(state.value.elements))
      status.value = 'saved'
    } catch (error) {
      // A failed read is not proof of an empty slot. Never write over it.
      status.value = 'unavailable'
      trackZineException(error, { error_source: 'local_draft_recover' })
    }
  }

  // The editor can open a different project after recovery. Keep the saved
  // draft intact without retaining a second project's photos in this tab.
  function releaseRecoveredImages() {
    images.clear()
  }

  async function drain() {
    while (queued && active.value) {
      queued = false
      const snapshot = hasDraft.value ? captureSnapshot() : undefined
      const edit = pendingText()
      const element = edit && snapshot?.elements[edit.id]
      if (edit && element?.type === 'text') Object.assign(element, edit)
      const release = snapshot && retainSnapshotObjectUrls(snapshot)
      try {
        // A Google return skips browser recovery. A starter opened afterwards
        // can use an empty slot, but must leave an existing account draft alone.
        if (revision === undefined) {
          const record = await readLocalDraft(owner)
          if (!active.value) return
          if (record.snapshot) {
            active.value = false
            status.value = 'idle'
            return
          }
          revision = record.revision
        }
        const next = snapshot ? await collectImages(snapshot, images) : new Map()
        if (queued || !active.value) continue
        revision = await writeLocalDraft(
          owner,
          revision,
          snapshot,
          next === images ? undefined : next
        )
        images = next
        reportedWriteError = false
        if (queued) continue
        dirty.value = false
        status.value = snapshot ? 'saved' : 'idle'
      } catch (error) {
        if (error instanceof LocalDraftConflict) {
          status.value = 'conflict'
          return
        }
        if (!reportedWriteError) {
          reportedWriteError = true
          trackZineException(error, { error_source: 'local_draft_write' })
        }
        if (!queued) status.value = 'error'
      } finally {
        release?.()
      }
    }
  }

  function save() {
    if (!active.value || owner !== draftOwner(page.props.user?.id)) return
    dirty.value = true
    if (status.value === 'unavailable' || status.value === 'conflict') return
    status.value = 'saving'
    queued = true
    writing ??= drain().finally(() => {
      writing = undefined
    })
  }

  async function promoteToCloud() {
    if (!active.value) return
    active.value = false
    await writing
    if (!revision || status.value === 'unavailable') return
    // Only retire this editor's revision. A newer copy belongs to another tab.
    await writeLocalDraft(owner, revision).catch(() => {})
  }

  // Only for retiring a confirmed browser copy. Sign-in never waits on a local write.
  const savedGuestRevision = () =>
    owner === 'guest' && active.value && status.value === 'saved' ? revision : undefined
  return {
    active,
    status,
    hasUnsavedLocalChanges,
    recover,
    releaseRecoveredImages,
    save,
    promoteToCloud,
    savedGuestRevision,
  }
}
