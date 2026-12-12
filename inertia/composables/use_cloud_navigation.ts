import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue'
import { useI18n } from '~/composables/use_i18n'

let guardHistory: ((event: PopStateEvent) => void) | undefined

// Register before Inertia initializes. Window popstate listeners can run in
// registration order even with capture enabled on a later listener.
export function guardEditorHistory(event: PopStateEvent) {
  guardHistory?.(event)
}

export function useCloudNavigation(
  hasUnsavedChanges: Ref<boolean>,
  cloudZineId: Ref<number | null>
) {
  const { t } = useI18n()
  let isReloadingConflict = false
  let editorUrl = ''
  let editorIndex: number | undefined
  let restoringHistory = false

  function rememberEditorLocation() {
    editorUrl = window.location.href
    editorIndex = window.navigation?.currentEntry?.index
  }

  watch(cloudZineId, rememberEditorLocation)

  function handleBeforeUnload(event: BeforeUnloadEvent) {
    if (!hasUnsavedChanges.value) return
    event.preventDefault()
    event.returnValue = ''
  }

  function handleBeforeVisit(event: DocumentEventMap['inertia:before']) {
    if (event.detail.visit.prefetch) return
    if (isReloadingConflict) {
      isReloadingConflict = false
      return
    }
    if (hasUnsavedChanges.value && !window.confirm(t('zines.recovery.leave'))) {
      event.preventDefault()
    }
  }

  // Inertia restores Back/Forward entries without firing its cancelable before event.
  // Stop the page swap and return to the editor entry when the user chooses to stay.
  function handlePopState(event: PopStateEvent) {
    if (restoringHistory) {
      restoringHistory = false
      event.stopImmediatePropagation()
      return
    }
    if (!hasUnsavedChanges.value || window.confirm(t('zines.recovery.leave'))) return
    event.stopImmediatePropagation()
    const index = window.navigation?.currentEntry?.index
    if (index !== undefined && editorIndex !== undefined && index !== editorIndex) {
      restoringHistory = true
      window.history.go(editorIndex - index)
      return
    }
    window.history.pushState({}, '', editorUrl)
  }

  onMounted(() => {
    rememberEditorLocation()
    guardHistory = handlePopState
    document.addEventListener('inertia:before', handleBeforeVisit)
    window.addEventListener('beforeunload', handleBeforeUnload)
  })
  onBeforeUnmount(() => {
    guardHistory = undefined
    document.removeEventListener('inertia:before', handleBeforeVisit)
    window.removeEventListener('beforeunload', handleBeforeUnload)
  })

  return {
    allowConflictReload() {
      isReloadingConflict = true
    },
  }
}
