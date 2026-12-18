import { router } from '@inertiajs/vue3'
import { ref } from 'vue'
import { client } from '~/client'

export const privateTabLocked = ref(false)
let privateTitle = ''
let verification = 0
let owner = 'guest'

export function isPrivatePage() {
  return /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?zines(?:\/\d+\/edit)?\/?$/.test(location.pathname)
}

function lockPrivateTab() {
  verification++
  if (privateTabLocked.value) return
  // Hide the app and any teleported dialogs synchronously, before a bfcache snapshot.
  document.documentElement.setAttribute('data-private-locked', '')
  privateTitle = document.title
  document.title = 'Fanzines'
  privateTabLocked.value = true
}

export async function verifyPrivateTab() {
  if (!navigator.onLine || owner === 'guest') return
  const attempt = ++verification
  try {
    const response = await fetch(client.urlFor('sessions.show'), {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    })
    if (!response.ok) return
    const { userId } = (await response.json()) as { userId: number }
    if (attempt !== verification) return
    if (draftOwner(userId) !== owner) {
      lockPrivateTab()
      return
    }
    if (!privateTabLocked.value) return
    document.title = privateTitle
    document.documentElement.removeAttribute('data-private-locked')
    privateTabLocked.value = false
  } catch {
    // Network failure is not proof of identity. The next online event or Retry checks again.
  }
}

const KEY = 'fanzines-draft-owner'

export function draftOwner(userId?: number) {
  return userId === undefined ? 'guest' : `user:${userId}`
}

export function canAccessDraft(draft: string) {
  if (draft === 'guest') return true
  try {
    return localStorage.getItem(KEY) === draft
  } catch {
    return false
  }
}

// Only fresh server responses can establish the account. Inertia history
// entries and the back/forward cache may predate a logout in another tab.
export function installDraftSession(userId?: number) {
  function remember(next: string) {
    verification++
    owner = next
    if (!navigator.onLine) return
    try {
      localStorage.setItem(KEY, owner)
    } catch {
      // Signed-in recovery stays disabled if we cannot verify the account.
    }
  }

  function checkSession() {
    if (isPrivatePage()) {
      if (!canAccessDraft(owner)) lockPrivateTab()
      if (privateTabLocked.value) void verifyPrivateTab()
      return
    }
    if (canAccessDraft(owner)) return
    router.clearHistory()
    window.location.reload()
  }

  remember(draftOwner(userId))
  router.on('before', (event) => {
    // Inertia otherwise tries to refill a missing history snapshot on pageshow,
    // replacing a live canvas before the returning owner can recover it.
    if (privateTabLocked.value && event.detail.visit.url.href === location.href) return false
  })
  router.on('navigate', () => {
    if (!privateTabLocked.value || isPrivatePage()) return
    verification++
    privateTabLocked.value = false
    document.documentElement.removeAttribute('data-private-locked')
  })
  router.on('success', ({ detail }) => remember(draftOwner(detail.page.props.user?.id)))
  window.addEventListener('storage', (event) => {
    if (event.key === KEY || event.key === null) checkSession()
  })
  window.addEventListener('pagehide', () => {
    if (isPrivatePage()) lockPrivateTab()
  })
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return
    if (privateTabLocked.value) void verifyPrivateTab()
    else checkSession()
  })
  window.addEventListener('online', () => {
    if (privateTabLocked.value) void verifyPrivateTab()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && isPrivatePage()) void verifyPrivateTab()
  })
}
