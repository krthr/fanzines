import { computed, ref } from 'vue'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

type StandaloneNavigator = Navigator & {
  standalone?: boolean
}

const installPrompt = ref<BeforeInstallPromptEvent | null>(null)
const isStandalone = ref(false)
const isOffline = ref(false)
const hasUpdate = ref(false)

let waitingWorker: ServiceWorker | null = null
let initialized = false
let shouldReloadOnControllerChange = false

function detectStandalone(): boolean {
  if (typeof window === 'undefined') {
    return false
  }

  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as StandaloneNavigator).standalone)
  )
}

function markUpdateReady(worker: ServiceWorker | null) {
  if (!worker) {
    return
  }

  waitingWorker = worker
  hasUpdate.value = true
}

function watchRegistration(registration: ServiceWorkerRegistration) {
  if (registration.waiting && navigator.serviceWorker.controller) {
    markUpdateReady(registration.waiting)
  }

  registration.addEventListener('updatefound', () => {
    const installing = registration.installing
    if (!installing) {
      return
    }

    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && navigator.serviceWorker.controller) {
        markUpdateReady(installing)
      }
    })
  })
}

function resolveEditorPath(pathname: string): string {
  const segment = pathname.split('/')[1]?.toLowerCase()
  if (segment === 'en' || segment === 'fr' || segment === 'pt-br') {
    return `/${segment}/editor`
  }

  return '/editor'
}

function collectLoadedAssetUrls(): string[] {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') {
    return []
  }

  const urls = new Set<string>()
  for (const entry of performance.getEntriesByType('resource')) {
    try {
      const url = new URL(entry.name)
      if (url.origin === window.location.origin && url.pathname.startsWith('/assets/')) {
        urls.add(url.href)
      }
    } catch {
      continue
    }
  }

  return Array.from(urls)
}

async function warmActiveRoutes() {
  try {
    const readyRegistration = await navigator.serviceWorker.ready
    const worker = readyRegistration.active ?? navigator.serviceWorker.controller
    if (!worker) {
      return
    }

    const currentPath = window.location.pathname
    worker.postMessage({ type: 'WARM_ROUTE', path: currentPath })

    const editorPath = resolveEditorPath(currentPath)
    if (editorPath !== currentPath) {
      worker.postMessage({ type: 'WARM_ROUTE', path: editorPath })
    }

    const assetUrls = collectLoadedAssetUrls()
    if (assetUrls.length > 0) {
      worker.postMessage({ type: 'WARM_ASSETS', urls: assetUrls })
    }
  } catch {
    // Ignore warming failures in restricted contexts.
  }
}

async function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !import.meta.env.PROD) {
    return
  }

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!shouldReloadOnControllerChange) {
      return
    }

    shouldReloadOnControllerChange = false
    window.location.reload()
  })

  try {
    const registration = await navigator.serviceWorker.register('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    })
    watchRegistration(registration)
    void warmActiveRoutes()
  } catch {
    // Registration can fail in restricted browsing contexts; the app still runs normally.
  }
}

export function initPwa() {
  if (typeof window === 'undefined' || initialized) {
    return
  }

  initialized = true
  isStandalone.value = detectStandalone()
  isOffline.value = !navigator.onLine

  window.addEventListener('online', () => {
    isOffline.value = false
  })

  window.addEventListener('offline', () => {
    isOffline.value = true
  })

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    installPrompt.value = event as BeforeInstallPromptEvent
  })

  window.addEventListener('appinstalled', () => {
    installPrompt.value = null
    isStandalone.value = true
  })

  if (document.readyState === 'complete') {
    void registerServiceWorker()
    return
  }

  window.addEventListener(
    'load',
    () => {
      void registerServiceWorker()
    },
    { once: true }
  )
}

export function usePwa() {
  const canInstall = computed(() => Boolean(installPrompt.value) && !isStandalone.value)

  async function promptInstall(): Promise<boolean> {
    const event = installPrompt.value
    if (!event) {
      return false
    }

    installPrompt.value = null

    try {
      await event.prompt()
      const choice = await event.userChoice
      return choice.outcome === 'accepted'
    } catch {
      return false
    }
  }

  function applyUpdate() {
    if (!waitingWorker) {
      return
    }

    shouldReloadOnControllerChange = true
    hasUpdate.value = false
    waitingWorker.postMessage({ type: 'SKIP_WAITING' })
  }

  return {
    canInstall,
    isStandalone,
    isOffline,
    hasUpdate,
    promptInstall,
    applyUpdate,
  }
}
