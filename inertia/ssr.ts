import { client } from '~/client'
import { createAppI18n, type AppLocale } from '~/i18n'
import { createInertiaApp } from '@inertiajs/vue3'
import { TuyauProvider } from '@adonisjs/inertia/vue'
import { renderToString } from '@vue/server-renderer'
import { createSSRApp, h, type DefineComponent } from 'vue'
import { resolvePageComponent } from '@adonisjs/inertia/helpers'

const appName = import.meta.env.VITE_APP_NAME || 'Fanzines'

function resolveLocale(value: unknown): AppLocale {
  return value === 'en' ? 'en' : 'es'
}

export default function render(page: any) {
  const locale = resolveLocale(page?.props?.locale)
  const i18n = createAppI18n(locale)

  return createInertiaApp({
    page,
    title: (title) => (title ? `${title} | ${appName}` : appName),
    render: renderToString,
    resolve: (name) => {
      return resolvePageComponent(
        `./pages/${name}.vue`,
        import.meta.glob<DefineComponent>('./pages/**/*.vue', { eager: true })
      )
    },
    setup: ({ App, props, plugin }) => {
      return createSSRApp({
        render: () => h(TuyauProvider, { client }, { default: () => h(App, props) }),
      })
        .use(plugin)
        .use(i18n)
    },
  })
}
