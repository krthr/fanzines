import {
  inject,
  onBeforeUnmount,
  provide,
  shallowRef,
  type App,
  type InjectionKey,
  type ShallowRef,
} from 'vue'
import { usePage } from '@inertiajs/vue3'
import { useRouter } from '@adonisjs/inertia/vue'
import { useI18n } from '~/composables/use_i18n'
import { useZineAnalytics, type ZineAnalyticsEvent } from '~/composables/use_zine_analytics'
import { useZineToast } from '~/composables/use_zine_toast'
import {
  createZineRuntime,
  type HostConfirmKind,
  type ZineRuntime,
  type ZineSession,
  type ZineSessionSnapshot,
} from '~/session/index'
import { defaultBrowserDraftStorageAdapter } from '~/session/adapters/browser_draft_storage_adapter'
import { BrowserHostAdapter } from '~/session/adapters/browser_host_adapter'
import { defaultBrowserMediaAdapter } from '~/session/adapters/browser_media_adapter'
import { defaultHttpCloudZineAdapter } from '~/session/adapters/http_cloud_zine_adapter'

const ZINE_RUNTIME_KEY: InjectionKey<ZineRuntime> = Symbol('zine-runtime')
const ZINE_SESSION_KEY: InjectionKey<VueZineSession> = Symbol('zine-session')

export type VueZineSession = {
  readonly session: ZineSession
  readonly state: Readonly<ShallowRef<ZineSessionSnapshot>>
}

function createDefaultBrowserRuntime(): ZineRuntime {
  const host = new BrowserHostAdapter({
    confirmPrompt: () => false,
    redirectToSignIn: (_locale, callbacks) => callbacks.onCancel(),
  })
  return createZineRuntime({
    cloud: defaultHttpCloudZineAdapter,
    storage: defaultBrowserDraftStorageAdapter,
    media: defaultBrowserMediaAdapter,
    host,
  })
}

export function installZineRuntime(app: App): ZineRuntime {
  const runtime = createDefaultBrowserRuntime()
  app.provide(ZINE_RUNTIME_KEY, runtime)
  return runtime
}

export function useZineRuntime(): ZineRuntime {
  return inject(ZINE_RUNTIME_KEY, () => createDefaultBrowserRuntime(), true)
}

export function provideZineSession(options?: { autosaveDelayMs?: number }): VueZineSession {
  const page = usePage()
  const router = useRouter()
  const { t, locale, currentLocale } = useI18n()
  const toast = useZineToast()
  const { trackZineEvent } = useZineAnalytics()

  const confirmMessages: Record<HostConfirmKind, string> = {
    legacy_handoff: t('zines.local.legacy'),
    overwrite_remix: t('zines.local.remix'),
  }

  const host = new BrowserHostAdapter({
    confirmPrompt: (kind) => typeof window !== 'undefined' && window.confirm(confirmMessages[kind]),
    redirectToSignIn: (_targetLocale, callbacks) => {
      router.post(
        { route: 'social_auth.redirect', routeParams: { provider: 'google' } },
        { next: 'editor', locale: locale.value },
        callbacks
      )
    },
  })

  const runtime = createZineRuntime({
    cloud: defaultHttpCloudZineAdapter,
    storage: defaultBrowserDraftStorageAdapter,
    media: defaultBrowserMediaAdapter,
    host,
    analytics: {
      track: (event, properties) =>
        trackZineEvent(
          event as ZineAnalyticsEvent,
          properties as Record<string, string | number | boolean | undefined>
        ),
    },
  })

  const session = runtime.openSession({
    userId: page.props.user?.id,
    locale: locale.value,
    isDefaultLocale: Boolean(currentLocale.value?.isDefault),
    autosaveDelayMs: options?.autosaveDelayMs,
  })

  const state = shallowRef<ZineSessionSnapshot>(session.snapshot)
  const unsubscribe = session.subscribe((next) => {
    state.value = next
  })

  const unsubscribeEvents = session.onEvent((event) => {
    if (event.type === 'cloud_saved' && !event.silent) {
      toast.add({
        title: event.created ? t('zines.toast.savedNew') : t('zines.toast.saved'),
      })
      return
    }
    if (event.type === 'handoff_failed') {
      toast.add({ color: 'error', title: t('zines.errors.handoffFailed') })
      return
    }
    if (event.type === 'remix_loaded') {
      toast.add({ title: t('reader.remixLoaded') })
    }
  })

  onBeforeUnmount(() => {
    unsubscribe()
    unsubscribeEvents()
    session.dispose()
    runtime.dispose()
  })

  const handle: VueZineSession = { session, state }
  provide(ZINE_SESSION_KEY, handle)
  return handle
}

export function useZineSession(): VueZineSession {
  const handle = inject(ZINE_SESSION_KEY, null)
  if (!handle) {
    throw new Error('useZineSession must be called inside a component using provideZineSession()')
  }
  return handle
}
