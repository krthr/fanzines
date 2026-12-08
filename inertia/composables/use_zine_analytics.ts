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

const RECENT_ERROR_TTL_MS = 1500
const seenErrorObjects = new WeakSet<object>()
const recentErrorKeys = new Map<string, number>()

let posthogClient: PostHog | null = null
let initPromise: Promise<PostHog | null> | null = null

function getApiKey(): string {
  const key = import.meta.env.VITE_POSTHOG_API_KEY
  return typeof key === 'string' ? key.trim() : ''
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

export function initZineAnalytics() {
  if (typeof window === 'undefined') return
  const apiKey = getApiKey()
  if (!apiKey || initPromise) return

  initPromise = import('posthog-js')
    .then(({ default: posthog }) => {
      posthog.init(apiKey, {
        autocapture: false,
        capture_pageview: 'history_change',
        persistence: 'memory',
        disable_session_recording: true,
        disable_surveys: true,
        disable_product_tours: true,
        disable_conversations: true,
        capture_heatmaps: false,
        capture_dead_clicks: false,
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
  if (typeof window === 'undefined' || !getApiKey()) return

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

export function captureZineException(error: unknown, properties: ZineAnalyticsProperties = {}) {
  if (!getApiKey() || shouldSkipError(error)) return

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
    if (!getApiKey()) return
    const payload = sharedProperties(properties)
    withPostHog((client) => {
      client.capture(event, payload)
    })
  }

  function trackZineException(error: unknown, properties: ZineAnalyticsProperties = {}) {
    if (!getApiKey()) return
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
