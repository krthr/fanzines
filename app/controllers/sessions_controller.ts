import type { HttpContext } from '@adonisjs/core/http'
import { DEFAULT_LOCALE, LOCALE_BY_CODE, type AppLocale } from '#values/locales'

export default class SessionsController {
  async create({ i18n, inertia, request, session }: HttpContext) {
    session.put('auth_locale', i18n.locale)

    return inertia.render('auth/login', {
      lastLoginMethod: request.cookie('last_login_method') as string | undefined,
    })
  }

  async destroy({ auth, i18n, inertia, response, session }: HttpContext) {
    const locale: AppLocale =
      i18n.locale in LOCALE_BY_CODE ? (i18n.locale as AppLocale) : DEFAULT_LOCALE

    await auth.use('web').logout()
    inertia.clearHistory()
    session.flash('success', i18n.t('auth.flash.loggedOut'))

    if (locale === DEFAULT_LOCALE) {
      return response.redirect().toRoute('home')
    }

    return response.redirect().toRoute('localized.home', { locale })
  }
}
