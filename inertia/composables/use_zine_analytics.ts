import { usePage } from '@inertiajs/vue3'
import { useI18n } from '~/composables/use_i18n'
import type { PostHog } from 'posthog-js'
import type { PageId } from '~/types/zine'

type ZineAnalyticsValue = string | number | boolean | null | undefined
type ZineAnalyticsProperties = Record<string, ZineAnalyticsValue>

export type ZineAnalyticsEvent =
  | 'zine_editor_opened'
  | 'zine_page_selected'
  | 'zine_text_element_added'
  | 'zine_shape_element_added'
  | 'zine_page_layout_added'
  | 'zine_page_layout_removed'
  | 'zine_template_applied'
  | 'zine_template_undone'
  | 'zine_images_uploaded'
  | 'zine_element_deleted'
  | 'zine_pdf_export_started'
  | 'zine_pdf_export_succeeded'
  | 'zine_pdf_export_failed'
  | 'zine_reset_confirmed'

export interface PostHogClientConfig {
  projectToken?: string
  host?: string
  strictMissingConfig?: boolean
  initialUserId?: string | null
}

const RECENT_ERROR_TTL_MS = 1500
const seenErrorObjects = new WeakSet<object>()
const recentErrorKeys = new Map<string, number>()

let posthogClient: PostHog | null = null
let initPromise: Promise<PostHog | null> | null = null
let runtimeToken = ''
let runtimeHost = ''
let identifiedUserId: string | null = null

function getProjectToken(): string {
  if (runtimeToken) return runtimeToken
  const key = import.meta.env.VITE_POSTHOG_PROJECT_TOKEN ?? import.meta.env.VITE_POSTHOG_API_KEY
  return typeof key === 'string' ? key.trim() : ''
}

function getHost(): string {
  if (runtimeHost) return runtimeHost
  const host = import.meta.env.VITE_POSTHOG_HOST
  return typeof host === 'string' ? host.trim() : ''
}

function hasPostHogConfig(): boolean {
  return Boolean(getProjectToken() && getHost())
}

function cleanProperties(properties: ZineAnalyticsProperties) {
  return Object.fromEntries(Object.entries(properties).filter(([, value]) => value !== undefined))
}

function normalizeException(error: unknown) {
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

export function initZineAnalytics(config?: PostHogClientConfig) {
  if (typeof window === 'undefined') return

  if (typeof config?.projectToken === 'string') {
    runtimeToken = config.projectToken.trim()
  }
  if (typeof config?.host === 'string') {
    runtimeHost = config.host.trim()
  }

  const token = getProjectToken()
  const host = getHost()

  if (!token) {
    if (config?.strictMissingConfig) {
      console.error(
        'POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_PROJECT_TOKEN is configured'
      )
    }
    return
  }

  if (!host) {
    if (config?.strictMissingConfig) {
      console.error(
        'POSTHOG_HOST variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_HOST is configured'
      )
    }
    return
  }

  if (initPromise) return

  const bootstrapUserId = config?.initialUserId?.trim() || null
  if (bootstrapUserId) {
    identifiedUserId = bootstrapUserId
  }

  initPromise = import('posthog-js')
    .then(({ default: posthog }) => {
      posthog.init(token, {
        api_host: host,
        defaults: '2026-08-30',
        autocapture: false,
        capture_pageview: 'history_change',
        persistence: 'memory',
        ...(bootstrapUserId
          ? {
              bootstrap: {
                distinctID: bootstrapUserId,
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
      posthogClient = posthog
      return posthog
    })
    .catch(() => null)
}

function withPostHog(callback: (client: PostHog) => void) {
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

  if (!userId) {
    if (identifiedUserId === null) return
    identifiedUserId = null
    withPostHog((client) => {
      client.reset()
    })
    return
  }

  if (identifiedUserId === userId) return

  const switchingAccount = identifiedUserId !== null
  identifiedUserId = userId
  withPostHog((client) => {
    if (switchingAccount) {
      client.reset()
    }
    client.identify(userId)
  })
}

export function captureZineException(error: unknown, properties: ZineAnalyticsProperties = {}) {
  if (!hasPostHogConfig() || shouldSkipError(error)) return

  const normalized = normalizeException(error)
  const payload = cleanProperties({
    app: 'fanzines',
    surface: 'zine_editor',
    route_path: typeof window !== 'undefined' ? window.location.pathname : undefined,
    ...properties,
  })

  withPostHog((client) => {
    client.captureException(normalized, payload)
  })
}

export function useZineAnalytics() {
  const page = usePage()
  const { locale } = useI18n()

  function sharedProperties(properties: ZineAnalyticsProperties = {}) {
    return cleanProperties({
      app: 'fanzines',
      surface: 'zine_editor',
      route_path: page.url.split('?')[0],
      locale: locale.value,
      page_id: properties.page_id as PageId | undefined,
      ...properties,
    })
  }

  function trackZineEvent(event: ZineAnalyticsEvent, properties: ZineAnalyticsProperties = {}) {
    if (!hasPostHogConfig()) return
    const payload = sharedProperties(properties)
    withPostHog((client) => {
      client.capture(event, payload)
    })
  }

  function trackZineException(error: unknown, properties: ZineAnalyticsProperties = {}) {
    if (!hasPostHogConfig()) return
    const normalized = normalizeException(error)
    const payload = sharedProperties(properties)
    withPostHog((client) => {
      client.captureException(normalized, payload)
    })
  }

  return {
    trackZineEvent,
    trackZineException,
  }
}
