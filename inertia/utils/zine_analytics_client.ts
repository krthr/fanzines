import type { PostHog } from 'posthog-js'

// Capture this before PostHog patches fetch. An app image route can redirect to
// R2, where session headers would cross origins and trigger a CORS preflight.
export const fetchWithoutTracing = globalThis.fetch.bind(globalThis)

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

const privateQueryKeys = ['q', 'code', 'state', 'token', 'signature', 'X-Amz-Signature']
const RECENT_ERROR_TTL_MS = 1500
const seenErrorObjects = new WeakSet<object>()
const recentErrorKeys = new Map<string, number>()

let posthogClient: PostHog | null = null
let initPromise: Promise<PostHog | null> | null = null
let runtimeToken = ''
let runtimeHost = ''
let runtimeUiHost = ''
let pendingUserId: string | null = null

export function hasPostHogConfig(): boolean {
  return Boolean(runtimeToken && runtimeHost)
}

export function cleanAnalyticsProperties(properties: ZineAnalyticsProperties) {
  return Object.fromEntries(Object.entries(properties).filter(([, value]) => value !== undefined))
}

// PostHog also copies landing URLs into person properties. Scrub those copies
// at the transmission boundary without changing navigation or OAuth state.
function scrubPageProperties(properties?: Record<string, unknown> | null) {
  if (!properties) return
  for (const key of Object.keys(properties)) {
    if (/^\$.*title$/.test(key)) {
      delete properties[key]
      continue
    }
    if (key !== 'route_path' && !/^\$.*(?:url|pathname|referrer)$/.test(key)) continue
    const value = properties[key]
    if (typeof value !== 'string') continue
    properties[key] = value
      .split(/[?#]/, 1)[0]
      .replace(/\/z\/[^/]+/, '/z/:publicId')
      .replace(/\/(?:assets|zine-assets|zine-covers)\/.+/, '/assets/:asset')
  }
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
  pendingUserId = null
  recentErrorKeys.clear()
}

export function initZineAnalytics(config?: PostHogClientConfig) {
  if (typeof window === 'undefined') return

  // PostHog copies document.referrer verbatim, even when it masks the current URL.
  if (window.document?.referrer) {
    const referrer = new URL(window.document.referrer)
    if (
      referrer.origin === window.location.origin &&
      privateQueryKeys.some((key) => referrer.searchParams.has(key))
    )
      return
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

  if (config?.initialUserId !== undefined) {
    pendingUserId = config.initialUserId
  }

  const token = runtimeToken
  const host = runtimeHost
  const uiHost = runtimeUiHost
  const loadClient = config?.loadClient ?? (() => import('posthog-js').then((mod) => mod.default))

  initPromise = loadClient()
    .then((posthog) => {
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
        custom_personal_data_properties: privateQueryKeys,
        before_send(event) {
          if (!event) return null
          scrubPageProperties(event.properties)
          scrubPageProperties(event.properties.$set)
          scrubPageProperties(event.properties.$set_once)
          scrubPageProperties(event.$set)
          scrubPageProperties(event.$set_once)
          return event
        },
        persistence: 'localStorage+cookie',
        loaded() {
          // Reconcile the stored identity before PostHog sends its first pageview.
          posthogClient = posthog
          syncZineAnalyticsUser(pendingUserId)
        },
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
      return posthog
    })
    .catch(() => {
      initPromise = null
      return null
    })
}

export function withPostHog(callback: (client: PostHog) => void) {
  if (typeof window === 'undefined' || !hasPostHogConfig()) return

  function run(client: PostHog | null) {
    if (!client) return
    try {
      callback(client)
    } catch {
      // A failure in the reporter must not interrupt recovery or report itself recursively.
    }
  }

  if (posthogClient) return run(posthogClient)
  if (!initPromise) initZineAnalytics()
  void initPromise?.then(run)
}

export function syncZineAnalyticsUser(userId: string | null) {
  if (typeof window === 'undefined' || !hasPostHogConfig()) return

  const normalizedUserId = userId?.trim() || null

  if (!posthogClient) {
    pendingUserId = normalizedUserId
    return
  }

  if (posthogClient.get_property('$user_state') === 'identified') {
    if (posthogClient.get_distinct_id() === normalizedUserId) return
    posthogClient.reset()
  }

  if (normalizedUserId) posthogClient.identify(normalizedUserId)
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
