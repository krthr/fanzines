import './css/fanzines.css'
import 'vue-sonner/style.css'
import { client } from '~/client'
import { createAppI18n, getLocaleMeta, type AppLocale } from '~/i18n'
import { createInertiaApp, router } from '@inertiajs/vue3'
import { TuyauProvider } from '@adonisjs/inertia/vue'
import { createApp, createSSRApp, type DefineComponent, h } from 'vue'
import { resolvePageComponent } from '@adonisjs/inertia/helpers'
import { initZineAnalytics, captureZineException } from '~/composables/use_zine_analytics'

const appName = import.meta.env.VITE_APP_NAME || 'Fanzines'

function resolveLocale(value: unknown): AppLocale {
  return value === 'en' ? 'en' : 'es'
}

createInertiaApp({
  title: (title) => (title ? `${title} | ${appName}` : appName),
  resolve: (name) => {
    return resolvePageComponent(
      `./pages/${name}.vue`,
      import.meta.glob<DefineComponent>('./pages/**/*.vue')
    )
  },
  setup({ el, App, props, plugin }) {
    const initialLocale = resolveLocale(props.initialPage.props.locale)
    const i18n = createAppI18n(initialLocale)

    router.on('navigate', (event) => {
      const nextLocale = resolveLocale(event.detail.page.props.locale)
      if (i18n.global.locale.value !== nextLocale) {
        i18n.global.locale.value = nextLocale
      }
      const language = getLocaleMeta(nextLocale).language
      document.documentElement.lang = language

      const jsonLdElement = document.getElementById('fanzines-jsonld')
      if (!jsonLdElement?.textContent) return

      try {
        const data = JSON.parse(jsonLdElement.textContent)
        data.inLanguage = language
        data.description = i18n.global.t('app.description')
        jsonLdElement.textContent = JSON.stringify(data)
      } catch {
        // Leave existing JSON-LD intact if parsing fails.
      }
    })

    initZineAnalytics()

    const createVueApp = props.serverRendered ? createSSRApp : createApp
    const vueApp = createVueApp({
      render: () => h(TuyauProvider, { client }, { default: () => h(App, props) }),
    })

    const existingErrorHandler = vueApp.config.errorHandler
    vueApp.config.errorHandler = (error, instance, info) => {
      captureZineException(error, {
        error_source: 'vue_error_handler',
        vue_info: info,
        locale: i18n.global.locale.value,
      })
      if (existingErrorHandler) {
        existingErrorHandler(error, instance, info)
      } else {
        console.error(error)
      }
    }

    vueApp.use(plugin).use(i18n).mount(el)
  },
  progress: {
    color: '#d25a36',
  },
})
