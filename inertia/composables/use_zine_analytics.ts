import { usePage } from '@inertiajs/vue3'
import { useI18n } from '~/composables/use_i18n'
import type { PageId } from '~/types/zine'
import {
  captureZineException,
  cleanAnalyticsProperties,
  hasPostHogConfig,
  initZineAnalytics,
  normalizeAnalyticsException,
  syncZineAnalyticsUser,
  withPostHog,
  type PostHogClientConfig,
  type ZineAnalyticsProperties,
} from '~/utils/zine_analytics_client'

export type { PostHogClientConfig }
export { captureZineException, initZineAnalytics, syncZineAnalyticsUser }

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
  | 'zine_file_exported'
  | 'zine_file_export_failed'
  | 'zine_file_imported'
  | 'zine_file_import_failed'
  | 'zine_file_import_undone'
  | 'zine_reset_confirmed'

export function useZineAnalytics() {
  const page = usePage()
  const { locale } = useI18n()

  function sharedProperties(properties: ZineAnalyticsProperties = {}) {
    return cleanAnalyticsProperties({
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
    const normalized = normalizeAnalyticsException(error)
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
