import { client } from '~/client'
import { createInertiaApp } from '@inertiajs/vue3'
import { TuyauProvider } from '@adonisjs/inertia/vue'
import { renderToString } from '@vue/server-renderer'
import { createSSRApp, h, type DefineComponent } from 'vue'
import { resolvePageComponent } from '@adonisjs/inertia/helpers'
import { installZineRuntime } from '~/composables/use_zine_session'

const appName = import.meta.env.VITE_APP_NAME || 'Fanzines'

export default function render(page: any) {
  return createInertiaApp({
    page,
    title: (title, currentPage) => {
      if (currentPage?.props?.hideBranding === true) {
        return title || appName
      }
      return title ? `${title} | ${appName}` : appName
    },
    render: renderToString,
    resolve: (name) => {
      return resolvePageComponent(
        `./pages/${name}.vue`,
        import.meta.glob<DefineComponent>('./pages/**/*.vue', { eager: true })
      )
    },
    setup: ({ App, props, plugin }) => {
      const ssrApp = createSSRApp({
        render: () => h(TuyauProvider, { client }, { default: () => h(App, props) }),
      })
      installZineRuntime(ssrApp)
      return ssrApp.use(plugin)
    },
  })
}
