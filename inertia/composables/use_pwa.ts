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
const isIosSafari = ref(false)
const isIosInstallGuideOpen = ref(false)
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

function detectIosSafari(): boolean {
  if (typeof window === 'undefined') {
    return false
  }

  const ua = navigator.userAgent || ''
  const isIosDevice =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  if (!isIosDevice) {
    return false
  }

  const isWebKit = /AppleWebKit/i.test(ua)
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua)
  return isWebKit && !isOtherIosBrowser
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

export async function warmLoadedAssets() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !import.meta.env.PROD) {
    return
  }

  try {
    const readyRegistration = await navigator.serviceWorker.ready
    const worker = readyRegistration.active ?? navigator.serviceWorker.controller
    if (!worker) {
      return
    }

    const assetUrls = collectLoadedAssetUrls()
    if (assetUrls.length > 0) {
      worker.postMessage({ type: 'WARM_ASSETS', urls: assetUrls })
    }
  } catch {
    // Ignore warming failures in restricted contexts.
  }
}

async function warmCurrentRoute() {
  try {
    const readyRegistration = await navigator.serviceWorker.ready
    const worker = readyRegistration.active ?? navigator.serviceWorker.controller
    if (!worker) {
      return
    }

    worker.postMessage({ type: 'WARM_ROUTE', path: window.location.pathname })
    await warmLoadedAssets()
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
      waitingWorker = null
      hasUpdate.value = false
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
    void warmCurrentRoute()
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
  isIosSafari.value = detectIosSafari()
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
    isIosInstallGuideOpen.value = false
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
  const canInstall = computed(
    () => !isStandalone.value && (Boolean(installPrompt.value) || isIosSafari.value)
  )

  async function promptInstall(): Promise<boolean> {
    const event = installPrompt.value
    if (!event) {
      if (isIosSafari.value && !isStandalone.value) {
        isIosInstallGuideOpen.value = true
      }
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
    isIosInstallGuideOpen,
    isOffline,
    hasUpdate,
    promptInstall,
    applyUpdate,
  }
}
