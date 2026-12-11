import { computed, ref } from 'vue'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

type StandaloneNavigator = Navigator & {
  standalone?: boolean
}

export type SafariInstallTarget = 'ios' | 'macos'

interface LaunchFileHandle {
  kind?: string
  name?: string
  getFile: () => Promise<File>
}

interface LaunchParams {
  files?: readonly LaunchFileHandle[]
}

interface LaunchQueue {
  setConsumer: (consumer: (launchParams: LaunchParams) => void | Promise<void>) => void
}

type LaunchQueueWindow = Window & {
  launchQueue?: LaunchQueue
}

export type LaunchFileHandler = (file: File) => void | Promise<void>

const installPrompt = ref<BeforeInstallPromptEvent | null>(null)
const isStandalone = ref(false)
const safariInstallTarget = ref<SafariInstallTarget | null>(null)
const isInstallGuideOpen = ref(false)
const isOffline = ref(false)
const hasUpdate = ref(false)

let waitingWorker: ServiceWorker | null = null
let initialized = false
let shouldReloadOnControllerChange = false
const pendingLaunchHandles: LaunchFileHandle[] = []
let activeLaunchFileHandler: LaunchFileHandler | null = null

async function deliverLaunchHandle(handle: LaunchFileHandle, handler: LaunchFileHandler) {
  try {
    const file = await handle.getFile()
    await handler(file)
  } catch {
    // Ignore unreadable OS launch handles.
  }
}

function initLaunchQueue() {
  if (typeof window === 'undefined') return
  const queue = (window as LaunchQueueWindow).launchQueue
  if (!queue || typeof queue.setConsumer !== 'function') return

  queue.setConsumer((launchParams) => {
    const files = launchParams?.files
    if (!files || files.length === 0) return

    const firstHandle = files[0]
    if (!firstHandle || typeof firstHandle.getFile !== 'function') return

    if (activeLaunchFileHandler) {
      void deliverLaunchHandle(firstHandle, activeLaunchFileHandler)
      return
    }

    pendingLaunchHandles.push(firstHandle)
  })
}

export function subscribePwaLaunchFiles(handler: LaunchFileHandler): () => void {
  activeLaunchFileHandler = handler

  if (pendingLaunchHandles.length > 0) {
    const handle = pendingLaunchHandles.shift()
    if (handle) {
      void deliverLaunchHandle(handle, handler)
    }
  }

  return () => {
    if (activeLaunchFileHandler === handler) {
      activeLaunchFileHandler = null
    }
  }
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') {
    return false
  }

  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as StandaloneNavigator).standalone)
  )
}

function detectSafariInstallTarget(): SafariInstallTarget | null {
  if (typeof window === 'undefined') {
    return null
  }

  const ua = navigator.userAgent || ''
  const isWebKit = /AppleWebKit/i.test(ua)
  const isOtherBrowser =
    /Chrome|Chromium|CriOS|FxiOS|Edg|EdgiOS|OPR|OPiOS|Android|DuckDuckGo/i.test(ua)
  if (!isWebKit || isOtherBrowser) {
    return null
  }

  const isIosDevice =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  if (isIosDevice) {
    return 'ios'
  }

  if (!/Macintosh/i.test(ua) || !/Safari\//i.test(ua)) {
    return null
  }

  const versionMatch = ua.match(/Version\/(\d+)/i)
  const majorVersion = versionMatch ? Number(versionMatch[1]) : 0
  return majorVersion >= 17 ? 'macos' : null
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
      if (installing.state !== 'installed' || !navigator.serviceWorker.controller) {
        return
      }

      markUpdateReady(installing)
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
      if (
        url.origin === window.location.origin &&
        (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/images/'))
      ) {
        urls.add(url.href)
      }
    } catch {
      continue
    }
  }

  return Array.from(urls)
}

function resolveServiceWorkerUrl(): string | null {
  if (typeof document === 'undefined') {
    return null
  }

  const meta = document.querySelector<HTMLMetaElement>('meta[name="service-worker"]')
  return meta?.content || null
}

export async function warmLoadedAssets(extraUrls: readonly string[] = []) {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return
  }

  if (!resolveServiceWorkerUrl()) {
    return
  }

  try {
    const readyRegistration = await navigator.serviceWorker.ready
    const worker = readyRegistration.active ?? navigator.serviceWorker.controller
    if (!worker) {
      return
    }

    const assetUrls = new Set(collectLoadedAssetUrls())
    for (const rawUrl of extraUrls) {
      try {
        assetUrls.add(new URL(rawUrl, window.location.origin).href)
      } catch {
        continue
      }
    }

    if (assetUrls.size === 0) {
      return
    }

    worker.postMessage({ type: 'WARM_ASSETS', urls: Array.from(assetUrls) })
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
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return
  }

  const swUrl = resolveServiceWorkerUrl()
  if (!swUrl) {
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
    const registration = await navigator.serviceWorker.register(swUrl, {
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
  initLaunchQueue()
  isStandalone.value = detectStandalone()
  safariInstallTarget.value = detectSafariInstallTarget()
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
    isInstallGuideOpen.value = false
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
    () =>
      !isStandalone.value && (Boolean(installPrompt.value) || safariInstallTarget.value !== null)
  )

  async function promptInstall(): Promise<boolean> {
    const event = installPrompt.value
    if (!event) {
      if (safariInstallTarget.value && !isStandalone.value) {
        isInstallGuideOpen.value = true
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
    safariInstallTarget,
    isInstallGuideOpen,
    isOffline,
    hasUpdate,
    promptInstall,
    applyUpdate,
  }
}
