import { useI18n } from '~/composables/use_i18n'
import { usePageLayouts } from '~/composables/use_page_layouts'
import {
  clearActiveReplaceUndo,
  setActiveReplaceUndoCleanup,
  useZineStore,
} from '~/composables/use_zine_store'
import { useZineToast } from '~/composables/use_zine_toast'
import type { ZineSnapshot } from '~/types/zine'

const UNDO_TOAST_DURATION_MS = 8000

type ActiveUndoEntry = {
  snapshot: ZineSnapshot
  toastId: number
  onUndo: () => void
}

let activeEntry: ActiveUndoEntry | null = null

export function useReplaceUndo() {
  const { restoreSnapshot, revokeSnapshotObjectUrls } = useZineStore()
  const { forgetLayouts } = usePageLayouts()
  const { t } = useI18n()
  const toast = useZineToast()

  function clearUndo() {
    if (!activeEntry) return
    const entry = activeEntry
    activeEntry = null
    toast.remove(entry.toastId)
    revokeSnapshotObjectUrls(entry.snapshot)
  }

  function offerUndo(options: {
    snapshot: ZineSnapshot
    title: string
    description: string
    onUndo: () => void
  }) {
    clearActiveReplaceUndo()
    const entry: ActiveUndoEntry = {
      snapshot: options.snapshot,
      toastId: 0,
      onUndo: options.onUndo,
    }
    entry.toastId = toast.add({
      title: options.title,
      description: options.description,
      duration: UNDO_TOAST_DURATION_MS,
      actions: [
        {
          label: t('editor.starters.undo'),
          icon: 'i-lucide-undo-2',
          onClick: () => {
            if (activeEntry !== entry) return
            activeEntry = null
            setActiveReplaceUndoCleanup(null)
            restoreSnapshot(entry.snapshot)
            forgetLayouts()
            entry.onUndo()
          },
        },
      ],
      onDismiss: () => {
        if (activeEntry !== entry) return
        activeEntry = null
        setActiveReplaceUndoCleanup(null)
        revokeSnapshotObjectUrls(entry.snapshot)
      },
    }).id
    activeEntry = entry
    setActiveReplaceUndoCleanup(clearUndo)
  }

  return { offerUndo, clearUndo }
}
