import './css/fanzines.css'
import 'vue-sonner/style.css'
import { client } from '~/client'
import { getLocaleMeta, type AppLocale } from '~/i18n'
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
    let currentLocale: AppLocale = resolveLocale(props.initialPage.props.locale)

    router.on('navigate', (event) => {
      currentLocale = resolveLocale(event.detail.page.props.locale)
      const language = getLocaleMeta(currentLocale).language
      document.documentElement.lang = language

      const jsonLdElement = document.getElementById('fanzines-jsonld')
      if (!jsonLdElement?.textContent) return

      const translations = event.detail.page.props.translations as
        Record<string, string> | undefined
      const description = translations?.['app.description']

      try {
        const data = JSON.parse(jsonLdElement.textContent)
        data.inLanguage = language
        if (description) {
          data.description = description
        }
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
