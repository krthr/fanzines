const CACHE_PREFIX = 'fanzines-'
const CACHE_VERSION = 'v4'

const STATIC_CACHE = `${CACHE_PREFIX}static-${CACHE_VERSION}`
const ASSETS_CACHE = `${CACHE_PREFIX}assets-${CACHE_VERSION}`
const PAGES_CACHE = `${CACHE_PREFIX}pages-${CACHE_VERSION}`
const INERTIA_CACHE = `${CACHE_PREFIX}inertia-${CACHE_VERSION}`
const FONTS_CACHE = `${CACHE_PREFIX}fonts-${CACHE_VERSION}`

const ACTIVE_CACHES = new Set([STATIC_CACHE, ASSETS_CACHE, PAGES_CACHE, INERTIA_CACHE, FONTS_CACHE])

const PRECACHE_URLS = [
  '/offline.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/images/fold-guide.webp',
  '/images/fold-guide-en.webp',
  '/images/house/cover.webp',
  '/images/house/market.webp',
  '/images/house/bar.webp',
  '/images/house/arch.webp',
  '/images/templates/botanical-specimen.webp',
  '/images/templates/comic-action.webp',
  '/images/templates/photo-street.webp',
  '/images/templates/photo-sunlit.webp',
  '/images/templates/recipe-kitchen.webp',
  '/images/templates/storybook-scene.webp',
]

const MAX_ASSETS_ENTRIES = 120
const MAX_FONTS_ENTRIES = 60

const CACHEABLE_PAGE_PATH =
  /^(?:\/|\/(?:en|fr|pt-br)\/?|(?:\/(?:en|fr|pt-br))?\/(?:editor|templates|privacy|terms)\/?)$/
const EDITOR_PAGE_PATH = /^(?:\/(?:en|fr|pt-br))?\/editor\/?$/
const EDITOR_FALLBACK_PATHS = ['/editor', '/en/editor', '/fr/editor', '/pt-br/editor']
const AUTH_MUTATION_PATH = /^(?:\/(?:en|fr|pt-br))?\/logout\/?$|^\/oauth\//
const STATIC_ASSET_PATH =
  /^\/(?:images|icons)\/|\/(?:favicon\.ico|favicon\.svg|apple-touch-icon\.png|manifest\.webmanifest)$/
const DEV_BYPASS_PREFIXES = ['/@vite', '/@fs', '/@id', '/node_modules', '/__vite_ping', '/inertia/']

function normalizePageKey(url) {
  const pathname =
    url.pathname.length > 1 && url.pathname.endsWith('/') ? url.pathname.slice(0, -1) : url.pathname
  return `${url.origin}${pathname}`
}

function isDevRequestPath(pathname) {
  return DEV_BYPASS_PREFIXES.some((prefix) => pathname.startsWith(prefix))
}

function isBasicOkResponse(response) {
  return Boolean(response && response.ok && response.status === 200 && response.type === 'basic')
}

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName)
  const keys = await cache.keys()
  if (keys.length <= maxEntries) {
    return
  }

  const excess = keys.length - maxEntries
  await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)))
}

async function clearDynamicCaches() {
  await Promise.all([caches.delete(PAGES_CACHE), caches.delete(INERTIA_CACHE)])
}

async function hasInertiaFlash(response) {
  try {
    const payload = await response.clone().json()
    return Boolean(payload?.flash?.success || payload?.flash?.error)
  } catch {
    return false
  }
}

async function warmHtmlRoute(pathname) {
  if (!CACHEABLE_PAGE_PATH.test(pathname)) {
    return
  }

  const pageUrl = new URL(pathname, self.location.origin)
  const cacheKey = normalizePageKey(pageUrl)
  const cache = await caches.open(PAGES_CACHE)

  try {
    const response = await fetch(pageUrl.href, {
      headers: { Accept: 'text/html' },
      credentials: 'same-origin',
    })
    const contentType = response.headers.get('content-type') || ''
    if (!isBasicOkResponse(response) || response.redirected || !contentType.includes('text/html')) {
      return
    }

    await cache.put(cacheKey, response.clone())
  } catch {
    // Ignore background warm failures when offline or on flaky networks.
  }
}

async function warmAssets(urls) {
  const assetsCache = await caches.open(ASSETS_CACHE)
  const staticCache = await caches.open(STATIC_CACHE)

  for (const rawUrl of urls.slice(0, MAX_ASSETS_ENTRIES)) {
    if (typeof rawUrl !== 'string') {
      continue
    }

    let assetUrl
    try {
      assetUrl = new URL(rawUrl, self.location.origin)
    } catch {
      continue
    }

    if (assetUrl.origin !== self.location.origin) {
      continue
    }

    const isBuildAsset = assetUrl.pathname.startsWith('/assets/')
    const isImageAsset = assetUrl.pathname.startsWith('/images/')
    if (!isBuildAsset && !isImageAsset) {
      continue
    }

    const cache = isBuildAsset ? assetsCache : staticCache
    const existing = await cache.match(assetUrl.href)
    if (existing) {
      continue
    }

    try {
      const response = await fetch(assetUrl.href, { credentials: 'same-origin' })
      if (isBasicOkResponse(response)) {
        await cache.put(assetUrl.href, response.clone())
      }
    } catch {
      // Ignore asset warm failures when offline.
    }
  }

  await trimCache(ASSETS_CACHE, MAX_ASSETS_ENTRIES)
}

async function handleAuthMutation(request) {
  const response = await fetch(request)
  await clearDynamicCaches()
  return response
}

async function handleCacheFirst(request, cacheName, maxEntries) {
  const cache = await caches.open(cacheName)
  const cached = await cache.match(request)
  if (cached) {
    return cached
  }

  const response = await fetch(request)
  if (response && (response.ok || response.type === 'opaque')) {
    await cache.put(request, response.clone())
    if (maxEntries) {
      void trimCache(cacheName, maxEntries)
    }
  }

  return response
}

async function handleStaleWhileRevalidate(request, cacheName, event, maxEntries) {
  const cache = await caches.open(cacheName)
  const cached = await cache.match(request)

  const networkPromise = fetch(request)
    .then(async (response) => {
      if (response && (response.ok || response.type === 'opaque')) {
        await cache.put(request, response.clone())
        if (maxEntries) {
          void trimCache(cacheName, maxEntries)
        }
      }
      return response
    })
    .catch(() => null)

  if (cached) {
    event.waitUntil(networkPromise)
    return cached
  }

  const networkResponse = await networkPromise
  if (networkResponse) {
    return networkResponse
  }

  return new Response('', { status: 503, statusText: 'Offline' })
}

async function handleNavigation(request, url) {
  const cache = await caches.open(PAGES_CACHE)
  const isCacheablePage = CACHEABLE_PAGE_PATH.test(url.pathname)
  const pageKey = normalizePageKey(url)

  try {
    const response = await fetch(request)
    const contentType = response.headers.get('content-type') || ''

    if (
      isCacheablePage &&
      isBasicOkResponse(response) &&
      !response.redirected &&
      contentType.includes('text/html')
    ) {
      await cache.put(pageKey, response.clone())
    }

    return response
  } catch {
    if (isCacheablePage) {
      const cachedPage = await cache.match(pageKey)
      if (cachedPage) {
        return cachedPage
      }

      if (EDITOR_PAGE_PATH.test(url.pathname)) {
        for (const fallbackPath of EDITOR_FALLBACK_PATHS) {
          const fallbackMatch = await cache.match(`${url.origin}${fallbackPath}`)
          if (fallbackMatch) {
            return fallbackMatch
          }
        }
      }
    }

    const staticCache = await caches.open(STATIC_CACHE)
    const offlinePage = await staticCache.match('/offline.html')
    if (offlinePage) {
      return offlinePage
    }

    return new Response('Offline', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }
}

async function handleInertiaVisit(request, url, event) {
  const cache = await caches.open(INERTIA_CACHE)
  const pageKey = normalizePageKey(url)

  try {
    const response = await fetch(request)

    if (isBasicOkResponse(response) && response.headers.get('X-Inertia') === 'true') {
      const hasFlash = await hasInertiaFlash(response)
      if (!hasFlash) {
        await cache.put(pageKey, response.clone())
        event.waitUntil(warmHtmlRoute(url.pathname))
      }
    }

    return response
  } catch (error) {
    const cached = await cache.match(pageKey)
    if (cached) {
      return cached
    }

    throw error
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => {
      return cache.addAll(PRECACHE_URLS)
    })
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => {
        const stale = keys.filter((key) => key.startsWith(CACHE_PREFIX) && !ACTIVE_CACHES.has(key))
        return Promise.all(stale.map((key) => caches.delete(key)))
      })
      .then(() => self.clients.claim())
  )
})

self.addEventListener('message', (event) => {
  const data = event.data
  if (!data || typeof data !== 'object') {
    return
  }

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting()
    return
  }

  if (data.type === 'WARM_ROUTE' && typeof data.path === 'string') {
    event.waitUntil(warmHtmlRoute(data.path))
    return
  }

  if (data.type === 'WARM_ASSETS' && Array.isArray(data.urls)) {
    event.waitUntil(warmAssets(data.urls))
  }
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return
  }

  if (url.origin === self.location.origin && AUTH_MUTATION_PATH.test(url.pathname)) {
    event.respondWith(handleAuthMutation(request))
    return
  }

  if (request.method !== 'GET') {
    return
  }

  if (url.origin !== self.location.origin) {
    if (url.hostname === 'fonts.googleapis.com') {
      event.respondWith(handleStaleWhileRevalidate(request, FONTS_CACHE, event, MAX_FONTS_ENTRIES))
      return
    }

    if (url.hostname === 'fonts.gstatic.com') {
      event.respondWith(handleCacheFirst(request, FONTS_CACHE, MAX_FONTS_ENTRIES))
      return
    }

    return
  }

  if (url.pathname === '/sw.js' || isDevRequestPath(url.pathname)) {
    return
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(handleCacheFirst(request, ASSETS_CACHE, MAX_ASSETS_ENTRIES))
    return
  }

  if (STATIC_ASSET_PATH.test(url.pathname)) {
    event.respondWith(handleStaleWhileRevalidate(request, STATIC_CACHE, event))
    return
  }

  if (request.headers.get('X-Inertia') === 'true') {
    if (!CACHEABLE_PAGE_PATH.test(url.pathname) || request.headers.get('X-Inertia-Partial-Data')) {
      return
    }

    event.respondWith(handleInertiaVisit(request, url, event))
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request, url))
  }
})
