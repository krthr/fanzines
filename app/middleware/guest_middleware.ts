import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type { Authenticators } from '@adonisjs/auth/types'
import { DEFAULT_LOCALE, LOCALE_BY_CODE, type AppLocale } from '#values/locales'

export default class GuestMiddleware {
  async handle(
    ctx: HttpContext,
    next: NextFn,
    options: { guards?: (keyof Authenticators)[] } = {}
  ) {
    const locale =
      ctx.i18n.locale in LOCALE_BY_CODE ? (ctx.i18n.locale as AppLocale) : DEFAULT_LOCALE

    for (const guard of options.guards || [ctx.auth.defaultGuard]) {
      if (await ctx.auth.use(guard).check()) {
        if (locale === DEFAULT_LOCALE) {
          return ctx.response.redirect().toRoute('home')
        }

        return ctx.response.redirect().toRoute('localized.home', { locale })
      }
    }

    return next()
  }
}
