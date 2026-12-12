import './css/fanzines.css'
import { client } from '~/client'
import { createInertiaApp, router } from '@inertiajs/vue3'
import { TuyauProvider } from '@adonisjs/inertia/vue'
import { createApp, createSSRApp, type DefineComponent, h } from 'vue'
import { resolvePageComponent } from '@adonisjs/inertia/helpers'
import {
  initZineAnalytics,
  captureZineException,
  syncZineAnalyticsUser,
} from '~/composables/use_zine_analytics'
import { installEditorHistoryGuard } from '~/composables/use_cloud_navigation'
import { installDraftSession } from '~/utils/draft_session'
import { initPwa } from '~/composables/use_pwa'

const appName = import.meta.env.VITE_APP_NAME || 'Fanzines'

initPwa()
if (typeof window !== 'undefined') installEditorHistoryGuard()

createInertiaApp({
  title: (title, page) => {
    if (page?.props?.hideBranding === true) {
      return title || appName
    }
    return title ? `${title} | ${appName}` : appName
  },
  resolve: (name) => {
    return resolvePageComponent(
      `./pages/${name}.vue`,
      import.meta.glob<DefineComponent>('./pages/**/*.vue')
    )
  },
  setup({ el, App, props, plugin }) {
    installDraftSession(props.initialPage.props.user?.id)
    let currentLocale = props.initialPage.props.locale
    let currentComponent = props.initialPage.component

    function syncPageState(page: typeof props.initialPage) {
      const pageProps = page.props
      currentLocale = pageProps.locale
      currentComponent = page.component
      syncZineAnalyticsUser(pageProps.user ? String(pageProps.user.id) : null)
      const active = pageProps.locales?.find((item) => item.code === currentLocale)
      if (!active) {
        return
      }

      document.documentElement.lang = active.language
    }

    router.on('beforeUpdate', (event) => {
      syncPageState(event.detail.page)
    })

    router.on('navigate', (event) => {
      syncPageState(event.detail.page)
    })

    const initialUserId = props.initialPage.props.user
      ? String(props.initialPage.props.user.id)
      : null
    initZineAnalytics({
      ...props.initialPage.props.posthog,
      initialUserId,
    })

    const createVueApp = props.serverRendered ? createSSRApp : createApp
    const vueApp = createVueApp({
      render: () => h(TuyauProvider, { client }, { default: () => h(App, props) }),
    })

    const existingErrorHandler = vueApp.config.errorHandler
    vueApp.config.errorHandler = (error, instance, info) => {
      captureZineException(error, {
        surface: 'client',
        page_component: currentComponent,
        error_source: 'vue_error_handler',
        vue_info: info,
        locale: currentLocale,
      })
      if (existingErrorHandler) {
        existingErrorHandler(error, instance, info)
      } else {
        console.error(error)
      }
    }

    vueApp.use(plugin).mount(el)
  },
  progress: {
    color: '#d25a36',
  },
})
