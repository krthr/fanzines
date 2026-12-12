import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { useZineToast } from '~/composables/use_zine_toast'

let guardHistory: ((event: PopStateEvent, distance: number) => void) | undefined

// Inertia replaces history state even when saving scroll positions. On older
// browsers keep an index alongside that state so Back and Forward can both
// be undone without dropping entries from the forward history.
function trackHistoryPosition() {
  const { history } = window
  const push = history.pushState.bind(history)
  const replace = history.replaceState.bind(history)
  let position = history.state?.zinePosition ?? 0

  history.replaceState = (state, title, url) => {
    replace({ ...state, zinePosition: position }, title, url)
  }
  history.pushState = (state, title, url) => {
    push({ ...state, zinePosition: position + 1 }, title, url)
    position++
  }
  history.replaceState(history.state, '')
  window.addEventListener('popstate', (event) => {
    position = event.state?.zinePosition ?? position - 1
  })
  return () => position
}

// Register before Inertia initializes so a canceled traversal cannot swap
// the page before the editor has a chance to restore its history entry.
export function installEditorHistoryGuard() {
  const position = window.navigation?.currentEntry
    ? () => window.navigation.currentEntry!.index
    : trackHistoryPosition()
  let previous = position()
  document.addEventListener('inertia:navigate', () => {
    previous = position()
  })
  window.addEventListener('popstate', (event) => {
    const current = position()
    guardHistory?.(event, previous - current)
    previous = current
  })
}

export function useCloudNavigation(hasUnsavedChanges: Ref<boolean>, localChanges: Ref<boolean>) {
  const { t } = useI18n()
  const toast = useZineToast()
  const isLeaving = ref(false)
  let isReloadingConflict = false
  let restoringHistory = false

  function confirmLeave() {
    return window.confirm(t(localChanges.value ? 'zines.local.leave' : 'zines.recovery.leave'))
  }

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
    if (hasUnsavedChanges.value && !confirmLeave()) {
      event.preventDefault()
    }
  }

  function handleVisitStart(event: DocumentEventMap['inertia:start']) {
    if (!event.detail.visit.prefetch) isLeaving.value = true
  }

  function handleNavigationFailure(event: DocumentEventMap['inertia:networkError']) {
    // The persistent layout already handles navigation while offline.
    if (!isLeaving.value || event.defaultPrevented || !navigator.onLine) return
    event.preventDefault()
    toast.add({ color: 'error', title: t('zines.recovery.navigationFailed') })
  }

  function handleVisitFinish(event: DocumentEventMap['inertia:finish']) {
    if (!event.detail.visit.prefetch) isLeaving.value = false
  }

  // Inertia restores Back/Forward entries without firing its cancelable before event.
  function handlePopState(event: PopStateEvent, distance: number) {
    if (restoringHistory) {
      restoringHistory = false
      event.stopImmediatePropagation()
      return
    }
    if (!distance || !hasUnsavedChanges.value || confirmLeave()) return
    event.stopImmediatePropagation()
    restoringHistory = true
    window.history.go(distance)
  }

  onMounted(() => {
    guardHistory = handlePopState
    document.addEventListener('inertia:before', handleBeforeVisit)
    document.addEventListener('inertia:start', handleVisitStart)
    document.addEventListener('inertia:networkError', handleNavigationFailure)
    document.addEventListener('inertia:finish', handleVisitFinish)
    window.addEventListener('beforeunload', handleBeforeUnload)
  })
  onBeforeUnmount(() => {
    guardHistory = undefined
    document.removeEventListener('inertia:before', handleBeforeVisit)
    document.removeEventListener('inertia:start', handleVisitStart)
    document.removeEventListener('inertia:networkError', handleNavigationFailure)
    document.removeEventListener('inertia:finish', handleVisitFinish)
    window.removeEventListener('beforeunload', handleBeforeUnload)
  })

  return {
    isLeaving,
    allowConflictReload() {
      isReloadingConflict = true
    },
  }
}
