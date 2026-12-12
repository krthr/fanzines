import { router } from '@inertiajs/vue3'

const KEY = 'fanzines-draft-owner'

export function draftOwner(userId?: number) {
  return userId === undefined ? 'guest' : `user:${userId}`
}

export function canAccessDraft(owner: string) {
  if (owner === 'guest') return true
  try {
    return localStorage.getItem(KEY) === owner
  } catch {
    return false
  }
}

// Only fresh server responses can establish the account. Inertia history
// entries and the back/forward cache may predate a logout in another tab.
export function installDraftSession(userId?: number) {
  let owner = draftOwner(userId)
  function remember(next: string) {
    owner = next
    if (!navigator.onLine) return
    try {
      localStorage.setItem(KEY, owner)
    } catch {
      // Signed-in recovery stays disabled if we cannot verify the account.
    }
  }

  function checkSession() {
    if (canAccessDraft(owner)) return
    router.clearHistory()
    window.location.reload()
  }

  remember(owner)
  router.on('success', ({ detail }) => remember(draftOwner(detail.page.props.user?.id)))
  window.addEventListener('storage', (event) => {
    if (event.key === KEY || event.key === null) checkSession()
  })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) checkSession()
  })
}
