import { onBeforeUnmount, onMounted, ref, shallowRef, type Ref } from 'vue'
import { useRouter } from '@adonisjs/inertia/vue'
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

export function useCloudNavigation(
  hasUnsavedChanges: Ref<boolean>,
  isStartingHandoff: Ref<boolean>
) {
  const { t } = useI18n()
  const toast = useZineToast()
  const isLeaving = ref(false)
  const router = useRouter()
  const pendingLeave = shallowRef<(() => void) | null>(null)
  let approvedVisit = false
  let approvedDistance = 0
  let restoringHistory = false
  let refreshDistance = 0

  function runApprovedVisit(visit: () => void) {
    approvedVisit = true
    try {
      visit()
    } finally {
      approvedVisit = false
    }
  }

  function confirmLeave() {
    const resume = pendingLeave.value
    pendingLeave.value = null
    resume?.()
  }

  function handleBeforeUnload(event: BeforeUnloadEvent) {
    if (!hasUnsavedChanges.value || (isStartingHandoff.value && isLeaving.value)) return
    event.preventDefault()
    event.returnValue = ''
  }

  function handleBeforeVisit(event: DocumentEventMap['inertia:before']) {
    if (event.detail.visit.prefetch) return
    // A marked history entry triggers a replacement visit after the popstate guard.
    const { replace, url } = event.detail.visit
    if (refreshDistance && replace && url.href === window.location.href) {
      // Inertia preserves state for missing history entries by default. Even the
      // same cloud ID and version must replace changes we just chose to discard.
      event.detail.visit.preserveState = false
      return
    }
    if (approvedVisit || !hasUnsavedChanges.value) return
    const { visit } = event.detail
    // The editor only starts this redirect after storing its validated handoff.
    if (isStartingHandoff.value && visit.method === 'post') return
    event.preventDefault()
    pendingLeave.value ??= () => runApprovedVisit(() => router.visit({ href: url.href }, visit))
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
    // A successful visit replaces the marker. On failure return to the draft
    // whose editor is still mounted, keeping the failed Back available to retry.
    if (refreshDistance && window.history.state?.refreshCloudDraft) {
      restorePosition(refreshDistance)
    }
    refreshDistance = 0
  }

  function restorePosition(distance: number) {
    restoringHistory = true
    window.history.go(distance)
  }

  // Inertia restores Back/Forward entries without firing its cancelable before event.
  function handlePopState(event: PopStateEvent, distance: number) {
    if (restoringHistory) {
      restoringHistory = false
      event.stopImmediatePropagation()
      return
    }
    if (!distance) return
    const approved = approvedDistance === distance
    approvedDistance = 0
    if (!approved && hasUnsavedChanges.value) {
      event.stopImmediatePropagation()
      // Restore first, without pushing an entry that destroys Forward history.
      restorePosition(distance)
      pendingLeave.value ??= () => {
        approvedDistance = distance
        window.history.go(-distance)
      }
      return
    }
    refreshDistance = event.state?.refreshCloudDraft ? distance : 0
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
    pendingLeave,
    confirmLeave,
    reloadConflict: runApprovedVisit,
  }
}
