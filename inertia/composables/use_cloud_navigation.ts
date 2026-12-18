import { isPrivatePage } from '~/utils/draft_session'
import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import { useI18n } from '~/composables/use_i18n'
import { useZineToast } from '~/composables/use_zine_toast'

let refreshDistance = 0
let restoringHistory = false

function restorePosition(distance: number) {
  restoringHistory = true
  window.history.go(distance)
}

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
  // Keep private pages out of Inertia's history snapshots. An entry without
  // page data makes Inertia fetch it through the authenticated route on return.
  function forgetPrivatePage() {
    if (!isPrivatePage()) return
    window.history.replaceState({ refreshCloudDraft: true }, '')
  }
  forgetPrivatePage()
  document.addEventListener('inertia:clientVisit', forgetPrivatePage)
  document.addEventListener('inertia:success', () => {
    refreshDistance = 0
    forgetPrivatePage()
  })
  document.addEventListener('inertia:finish', (event) => {
    if (event.detail.visit.prefetch || !refreshDistance) return
    // A failed private visit leaves the previous page mounted. Keep its URL
    // and both history directions intact for another attempt.
    if (window.history.state?.refreshCloudDraft) restorePosition(refreshDistance)
    refreshDistance = 0
  })
  document.addEventListener('inertia:navigate', () => {
    previous = position()
    refreshDistance = 0
    forgetPrivatePage()
  })
  window.addEventListener('popstate', (event) => {
    const current = position()
    const distance = previous - current
    previous = current
    if (restoringHistory) {
      restoringHistory = false
      event.stopImmediatePropagation()
      return
    }
    refreshDistance = event.state?.refreshCloudDraft ? distance : 0
    guardHistory?.(event, distance)
  })
}

export function useCloudNavigation(hasUnsavedChanges: Ref<boolean>, localChanges: Ref<boolean>) {
  const { t } = useI18n()
  const toast = useZineToast()
  const isLeaving = ref(false)
  let isReloadingConflict = false

  function confirmLeave() {
    return window.confirm(t(localChanges.value ? 'zines.local.leave' : 'zines.recovery.leave'))
  }

  function handleBeforeUnload(event: BeforeUnloadEvent) {
    if (!hasUnsavedChanges.value) return
    event.preventDefault()
    event.returnValue = ''
  }

  function handleBeforeVisit(event: DocumentEventMap['inertia:before']) {
    if (event.defaultPrevented || event.detail.visit.prefetch) return
    // A marked history entry triggers a replacement visit after the popstate guard.
    const { replace, url } = event.detail.visit
    if (refreshDistance && replace && url.href === window.location.href) return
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
    if (event.detail.visit.prefetch) return
    isLeaving.value = false
  }

  // Inertia restores Back/Forward entries without firing its cancelable before event.
  function handlePopState(event: PopStateEvent, distance: number) {
    if (!distance) return
    if (hasUnsavedChanges.value && !confirmLeave()) {
      event.stopImmediatePropagation()
      refreshDistance = 0
      restorePosition(distance)
    }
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
    refreshCloudOnBack() {
      // The cached Inertia props predate autosaves. Back must fetch the saved version.
      window.history.replaceState({ refreshCloudDraft: true }, '')
    },
    allowConflictReload() {
      isReloadingConflict = true
    },
  }
}
