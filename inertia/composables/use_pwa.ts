import { computed, ref } from 'vue'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

export type SafariInstallTarget = 'ios' | 'macos'

interface LaunchFileHandle {
  kind?: string
  name?: string
  getFile: () => Promise<File>
}

type LaunchQueueWindow = Window & {
  launchQueue?: {
    setConsumer: (
      consumer: (launchParams: { files?: readonly LaunchFileHandle[] }) => void | Promise<void>
    ) => void
  }
}

export type LaunchFileHandler = (file: File) => void | Promise<void>

const installPrompt = ref<BeforeInstallPromptEvent | null>(null)
const isStandalone = ref(false)
const safariInstallTarget = ref<SafariInstallTarget | null>(null)
const isInstallGuideOpen = ref(false)
const isOffline = ref(false)
const hasUpdate = ref(false)
const updateBlocked = ref(false)

let waitingWorker: ServiceWorker | null = null
let initialized = false
let shouldReloadOnControllerChange = false
let pendingLaunchHandle: LaunchFileHandle | null = null
let activeLaunchFileHandler: LaunchFileHandler | null = null

async function deliverLaunchHandle(handle: LaunchFileHandle, handler: LaunchFileHandler) {
  try {
    await handler(await handle.getFile())
  } catch {
    // Ignore unreadable OS launch handles.
  }
}

function initLaunchQueue() {
  const queue = (window as LaunchQueueWindow).launchQueue
  if (!queue || typeof queue.setConsumer !== 'function') return

  queue.setConsumer((launchParams) => {
    const firstHandle = launchParams?.files?.[0]
    if (!firstHandle || typeof firstHandle.getFile !== 'function') return
    if (activeLaunchFileHandler) {
      void deliverLaunchHandle(firstHandle, activeLaunchFileHandler)
      return
    }
    pendingLaunchHandle = firstHandle
  })
}

export function subscribePwaLaunchFiles(handler: LaunchFileHandler): () => void {
  activeLaunchFileHandler = handler
  if (pendingLaunchHandle) {
    const handle = pendingLaunchHandle
    pendingLaunchHandle = null
    void deliverLaunchHandle(handle, handler)
  }
  return () => {
    if (activeLaunchFileHandler === handler) activeLaunchFileHandler = null
  }
}

function detectSafariInstallTarget(): SafariInstallTarget | null {
  const ua = navigator.userAgent || ''
  if (
    !/AppleWebKit/i.test(ua) ||
    /Chrome|Chromium|CriOS|FxiOS|Edg|EdgiOS|OPR|OPiOS|Android|DuckDuckGo/i.test(ua)
  ) {
    return null
  }
  if (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  ) {
    return 'ios'
  }
  if (!/Macintosh/i.test(ua) || !/Safari\//i.test(ua)) return null
  return Number(ua.match(/Version\/(\d+)/i)?.[1] ?? 0) >= 17 ? 'macos' : null
}

function markUpdateReady(worker: ServiceWorker | null) {
  if (!worker) return
  waitingWorker = worker
  hasUpdate.value = true
}

function watchRegistration(registration: ServiceWorkerRegistration) {
  if (registration.waiting && navigator.serviceWorker.controller) {
    markUpdateReady(registration.waiting)
  }
  registration.addEventListener('updatefound', () => {
    const installing = registration.installing
    if (!installing) return
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && navigator.serviceWorker.controller) {
        markUpdateReady(installing)
      }
    })
  })
}

const resolveServiceWorkerUrl = (): string | null =>
  typeof document === 'undefined'
    ? null
    : document.querySelector<HTMLMetaElement>('meta[name="service-worker"]')?.content || null

async function getActiveServiceWorker(): Promise<ServiceWorker | null> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !resolveServiceWorkerUrl()
  ) {
    return null
  }
  const ready = await navigator.serviceWorker.ready
  return ready.active ?? navigator.serviceWorker.controller
}

export async function warmLoadedAssets(extraUrls: readonly string[] = []) {
  try {
    const worker = await getActiveServiceWorker()
    if (!worker) return

    const assetUrls = new Set<string>()
    if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
      for (const entry of performance.getEntriesByType('resource')) {
        try {
          const url = new URL(entry.name)
          if (
            url.origin === window.location.origin &&
            (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/images/'))
          ) {
            assetUrls.add(url.href)
          }
        } catch {
          continue
        }
      }
    }
    for (const rawUrl of extraUrls) {
      try {
        assetUrls.add(new URL(rawUrl, window.location.origin).href)
      } catch {
        continue
      }
    }
    if (assetUrls.size > 0) worker.postMessage({ type: 'WARM_ASSETS', urls: Array.from(assetUrls) })
  } catch {
    // Ignore warming failures in restricted contexts.
  }
}

async function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
  const swUrl = resolveServiceWorkerUrl()
  if (!swUrl) return

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!shouldReloadOnControllerChange) {
      waitingWorker = null
      hasUpdate.value = false
      return
    }
    shouldReloadOnControllerChange = false
    // Edits can arrive after the reload request while the worker is activating.
    if (!updateBlocked.value) window.location.reload()
  })

  try {
    const registration = await navigator.serviceWorker.register(swUrl, {
      scope: '/',
      updateViaCache: 'none',
    })
    watchRegistration(registration)
    const worker = await getActiveServiceWorker()
    if (worker) {
      worker.postMessage({ type: 'WARM_ROUTE', path: window.location.pathname })
      void warmLoadedAssets()
    }
  } catch {
    // Registration can fail in restricted browsing contexts; the app still runs normally.
  }
}

export function initPwa() {
  if (typeof window === 'undefined' || initialized) return
  initialized = true
  initLaunchQueue()
  isStandalone.value =
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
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
  window.addEventListener('load', () => void registerServiceWorker(), { once: true })
}

export function usePwa() {
  const canInstall = computed(
    () =>
      !isStandalone.value && (Boolean(installPrompt.value) || safariInstallTarget.value !== null)
  )

  async function promptInstall(): Promise<boolean> {
    const event = installPrompt.value
    if (!event) {
      if (safariInstallTarget.value && !isStandalone.value) isInstallGuideOpen.value = true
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
    if (!waitingWorker || updateBlocked.value) return
    shouldReloadOnControllerChange = true
    hasUpdate.value = false
    waitingWorker.postMessage({ type: 'SKIP_WAITING' })
  }

  return {
    canInstall,
    safariInstallTarget,
    isInstallGuideOpen,
    isOffline,
    hasUpdate: computed(() => hasUpdate.value && !updateBlocked.value),
    updateBlocked,
    promptInstall,
    applyUpdate,
  }
}
