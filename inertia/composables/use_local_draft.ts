import { EditorOperation } from '~/utils/editor_operation'
import { useZineAnalytics } from '~/composables/use_zine_analytics'
import { computed, onBeforeUnmount, ref } from 'vue'
import { usePage } from '@inertiajs/vue3'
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
  const { state, hasDraft, captureSnapshot, restoreSnapshot } = useZineStore()
  const status = ref<LocalStatus>('idle')
  const dirty = ref(false)
  const active = ref(false)
  const hasUnsavedLocalChanges = computed(() => active.value && dirty.value)
  let revision = 0
  let images: DraftImages = new Map()
  let queued = false
  let writing: Promise<void> | undefined
  let disposed = false
  const { trackEditorFailure } = useZineAnalytics()
  let reportedFailure = false

  function reportFailure(operation: EditorOperation, error: unknown) {
    if (disposed || reportedFailure || owner !== draftOwner(page.props.user?.id)) return
    reportedFailure = true
    trackEditorFailure(
      'zine_local_draft_failed',
      operation,
      error,
      {
        status: status.value,
      },
      'warning'
    )
  }

  onBeforeUnmount(() => {
    disposed = true
    active.value = false
  })

  async function recover() {
    const operation = new EditorOperation('read_local')
    try {
      const record = await readLocalDraft(owner)
      if (disposed || owner !== draftOwner(page.props.user?.id)) return
      if (!canAccessDraft(owner)) throw new Error('Draft account changed')
      revision = record.revision
      if (!record.snapshot) return
      operation.step('restore_images')
      images = restoreImages(record.snapshot, record.images)
      operation.step('restore_snapshot')
      restoreSnapshot(record.snapshot)
      void ensureZineFontsLoaded(Object.values(state.value.elements))
      status.value = 'saved'
    } catch (error) {
      // A failed read is not proof of an empty slot. Never write over it.
      status.value = 'unavailable'
      reportFailure(operation, error)
    }
  }

  async function drain() {
    while (queued && active.value) {
      queued = false
      const snapshot = hasDraft.value ? captureSnapshot() : undefined
      const edit = pendingText()
      const element = edit && snapshot?.elements[edit.id]
      if (edit && element?.type === 'text') Object.assign(element, edit)
      const operation = new EditorOperation('collect_images')
      const release = snapshot && retainSnapshotObjectUrls(snapshot)
      try {
        const next = snapshot ? await collectImages(snapshot, images) : new Map()
        if (queued || !active.value) continue
        operation.step('write_local')
        revision = await writeLocalDraft(
          owner,
          revision,
          snapshot,
          next === images ? undefined : next
        )
        images = next
        if (queued) continue
        reportedFailure = false
        dirty.value = false
        status.value = snapshot ? 'saved' : 'idle'
      } catch (error) {
        if (error instanceof LocalDraftConflict) {
          status.value = 'conflict'
          return
        }
        if (queued || !active.value) continue
        status.value = 'error'
        reportFailure(operation, error)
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

  async function savedRevision() {
    await writing
    return status.value === 'saved' ? revision : undefined
  }

  return { active, status, hasUnsavedLocalChanges, recover, save, promoteToCloud, savedRevision }
}
