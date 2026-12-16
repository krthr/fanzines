import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'
import { DEFAULT_LOCALE, LOCALE_BY_CODE, type AppLocale } from '#values/locales'

export default class SessionsController {
  async create({ i18n, inertia, session }: HttpContext) {
    session.put('auth_locale', i18n.locale)
    return inertia.render('auth/login', {})
  }

  async destroy({ auth, i18n, inertia, response, session }: HttpContext) {
    const locale: AppLocale =
      i18n.locale in LOCALE_BY_CODE ? (i18n.locale as AppLocale) : DEFAULT_LOCALE
    const userId = auth.user ? String(auth.user.id) : null
    await auth.use('web').logout()

    if (userId) {
      const posthog = await app.container.make('posthog')
      posthog?.capture({
        distinctId: userId,
        event: 'user_logged_out',
        properties: { app: 'fanzines', surface: 'server', locale },
      })
    }

    inertia.clearHistory()
    session.flash('success', i18n.t('auth.flash.loggedOut'))
    return locale === DEFAULT_LOCALE
      ? response.redirect().toRoute('home')
      : response.redirect().toRoute('localized.home', { locale })
  }
}
