import type { PostHog } from 'posthog-js'

export type ZineAnalyticsValue = string | number | boolean | null | undefined
export type ZineAnalyticsProperties = Record<string, ZineAnalyticsValue>

export interface PostHogClientConfig {
  projectToken?: string
  captureTestEvents?: boolean
  host?: string
  uiHost?: string
  initialUserId?: string | null
  loadClient?: () => Promise<PostHog>
}

const RECENT_ERROR_TTL_MS = 1500
const seenErrorObjects = new WeakSet<object>()
const recentErrorKeys = new Map<string, number>()

let posthogClient: PostHog | null = null
let initPromise: Promise<PostHog | null> | null = null
let runtimeToken = ''
let runtimeHost = ''
let runtimeUiHost = ''
let identifiedUserId: string | null = null

export function hasPostHogConfig(): boolean {
  return Boolean(runtimeToken && runtimeHost)
}

export function cleanAnalyticsProperties(properties: ZineAnalyticsProperties) {
  return Object.fromEntries(Object.entries(properties).filter(([, value]) => value !== undefined))
}

export function normalizeAnalyticsException(error: unknown) {
  if (error instanceof Error) return error
  if (typeof error === 'string') return new Error(error)

  return new Error('Unknown client error', {
    cause: error,
  })
}

function getErrorKey(error: unknown) {
  if (error instanceof Error) {
    return `${error.name}:${error.message}:${error.stack?.split('\n')[1] ?? ''}`
  }

  return String(error)
}

function shouldSkipError(error: unknown) {
  if (error && typeof error === 'object') {
    if (seenErrorObjects.has(error)) return true
    seenErrorObjects.add(error)
  }

  const key = getErrorKey(error)
  const now = Date.now()
  const lastSeenAt = recentErrorKeys.get(key)

  if (lastSeenAt && now - lastSeenAt < RECENT_ERROR_TTL_MS) {
    return true
  }

  recentErrorKeys.set(key, now)

  for (const [recentKey, seenAt] of recentErrorKeys) {
    if (now - seenAt > RECENT_ERROR_TTL_MS) {
      recentErrorKeys.delete(recentKey)
    }
  }

  return false
}

export function resetZineAnalyticsClient() {
  posthogClient = null
  initPromise = null
  runtimeToken = ''
  runtimeHost = ''
  runtimeUiHost = ''
  identifiedUserId = null
  recentErrorKeys.clear()
}

function reconcileInitializedIdentity(posthog: PostHog, currentUserId: string | null) {
  const persistedState = posthog.get_property?.('$user_state')
  const persistedDistinctId = posthog.get_distinct_id?.()

  if (!currentUserId) {
    if (persistedState === 'identified') {
      posthog.reset()
    }
    return
  }

  if (
    persistedState === 'identified' &&
    persistedDistinctId &&
    persistedDistinctId !== currentUserId
  ) {
    posthog.reset()
    posthog.identify(currentUserId)
  }
}

export function initZineAnalytics(config?: PostHogClientConfig) {
  if (typeof window === 'undefined') return

  // PostHog copies document.referrer verbatim, even when it masks the current URL.
  if (window.document?.referrer) {
    const referrer = new URL(window.document.referrer)
    if (referrer.origin === window.location.origin && referrer.searchParams.has('q')) return
  }

  if (typeof config?.projectToken === 'string') {
    runtimeToken = config.projectToken.trim()
  }
  if (typeof config?.host === 'string') {
    runtimeHost = config.host.trim()
  }
  if (typeof config?.uiHost === 'string') {
    runtimeUiHost = config.uiHost.trim()
  }

  if (!hasPostHogConfig() || initPromise) return

  const initialUserId = config?.initialUserId?.trim() || null
  if (initialUserId) {
    identifiedUserId = initialUserId
  }

  const token = runtimeToken
  const host = runtimeHost
  const uiHost = runtimeUiHost
  const loadClient = config?.loadClient ?? (() => import('posthog-js').then((mod) => mod.default))

  initPromise = loadClient()
    .then((posthog) => {
      const currentUserId = identifiedUserId
      posthog.init(token, {
        api_host: host,
        ...(uiHost ? { ui_host: uiHost } : {}),
        defaults: '2026-08-30',
        // Browser tests intercept events locally. Avoid page-exit beacons after mock teardown.
        ...(config?.captureTestEvents
          ? { opt_out_useragent_filter: true, request_batching: false, capture_pageleave: false }
          : {}),
        autocapture: false,
        capture_pageview: 'history_change',
        // Directory searches may contain email addresses or private draft titles.
        mask_personal_data_properties: true,
        custom_personal_data_properties: ['q'],
        persistence: 'localStorage+cookie',
        ...(currentUserId
          ? {
              bootstrap: {
                distinctID: currentUserId,
                isIdentifiedID: true,
              },
            }
          : {}),
        disable_session_recording: true,
        disable_surveys: true,
        disable_product_tours: true,
        disable_conversations: true,
        capture_heatmaps: false,
        capture_dead_clicks: false,
        tracing_headers: [window.location.hostname],
        capture_exceptions: {
          capture_unhandled_errors: true,
          capture_unhandled_rejections: true,
          capture_console_errors: false,
        },
      })
      reconcileInitializedIdentity(posthog, currentUserId)
      posthog.persistence?.flush?.()
      posthogClient = posthog
      return posthog
    })
    .catch(() => {
      initPromise = null
      return null
    })
}

export function withPostHog(callback: (client: PostHog) => void) {
  if (typeof window === 'undefined' || !hasPostHogConfig()) return

  if (posthogClient) {
    callback(posthogClient)
    return
  }

  if (!initPromise) {
    initZineAnalytics()
  }

  void initPromise?.then((client) => {
    if (client) callback(client)
  })
}

export function syncZineAnalyticsUser(userId: string | null) {
  if (typeof window === 'undefined' || !hasPostHogConfig()) return

  const normalizedUserId = userId?.trim() || null

  if (!normalizedUserId) {
    if (identifiedUserId === null) return
    identifiedUserId = null
    if (posthogClient) {
      posthogClient.reset()
    }
    return
  }

  if (identifiedUserId === normalizedUserId) return

  const switchingAccount = identifiedUserId !== null
  identifiedUserId = normalizedUserId

  if (!posthogClient) {
    return
  }

  if (switchingAccount) {
    posthogClient.reset()
  }
  posthogClient.identify(normalizedUserId)
}

export function captureZineException(error: unknown, properties: ZineAnalyticsProperties = {}) {
  if (!hasPostHogConfig() || shouldSkipError(error)) return

  const normalized = normalizeAnalyticsException(error)
  const payload = cleanAnalyticsProperties({
    app: 'fanzines',
    surface: 'client',
    route_path: typeof window !== 'undefined' ? window.location.pathname : undefined,
    ...properties,
  })

  withPostHog((client) => {
    client.captureException(normalized, payload)
  })
}
