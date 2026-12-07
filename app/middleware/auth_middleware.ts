import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type { Authenticators } from '@adonisjs/auth/types'
import { urlFor } from '@adonisjs/core/services/url_builder'
import { DEFAULT_LOCALE, LOCALE_BY_CODE, type AppLocale } from '#values/locales'

export default class AuthMiddleware {
  async handle(
    ctx: HttpContext,
    next: NextFn,
    options: {
      guards?: (keyof Authenticators)[]
    } = {}
  ) {
    const locale =
      ctx.i18n.locale in LOCALE_BY_CODE ? (ctx.i18n.locale as AppLocale) : DEFAULT_LOCALE
    const loginRoute =
      locale === DEFAULT_LOCALE
        ? urlFor('sessions.create')
        : urlFor('localized.sessions.create', { locale })

    await ctx.auth.authenticateUsing(options.guards, { loginRoute })
    return next()
  }
}
