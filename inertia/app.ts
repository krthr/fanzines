import './css/fanzines.css'
import { client } from '~/client'
import { createInertiaApp, router } from '@inertiajs/vue3'
import { TuyauProvider } from '@adonisjs/inertia/vue'
import { createApp, createSSRApp, type DefineComponent, h } from 'vue'
import { resolvePageComponent } from '@adonisjs/inertia/helpers'
import { initZineAnalytics, captureZineException } from '~/composables/use_zine_analytics'
import { initPwa } from '~/composables/use_pwa'

const appName = import.meta.env.VITE_APP_NAME || 'Fanzines'

createInertiaApp({
  title: (title) => (title ? `${title} | ${appName}` : appName),
  resolve: (name) => {
    return resolvePageComponent(
      `./pages/${name}.vue`,
      import.meta.glob<DefineComponent>('./pages/**/*.vue')
    )
  },
  setup({ el, App, props, plugin }) {
    let currentLocale = props.initialPage.props.locale

    router.on('navigate', (event) => {
      const pageProps = event.detail.page.props
      currentLocale = pageProps.locale
      const active = pageProps.locales?.find((item) => item.code === currentLocale)
      if (!active) {
        return
      }

      document.documentElement.lang = active.language
    })

    initZineAnalytics()
    initPwa()

    const createVueApp = props.serverRendered ? createSSRApp : createApp
    const vueApp = createVueApp({
      render: () => h(TuyauProvider, { client }, { default: () => h(App, props) }),
    })

    const existingErrorHandler = vueApp.config.errorHandler
    vueApp.config.errorHandler = (error, instance, info) => {
      captureZineException(error, {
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
