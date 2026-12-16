import { I18n } from '@adonisjs/i18n'
import i18nManager from '@adonisjs/i18n/services/main'
import type { NextFn } from '@adonisjs/core/types/http'
import { type HttpContext, RequestValidator } from '@adonisjs/core/http'
import { LOCALES, LOCALE_BY_CODE, type AppLocale } from '#values/locales'

export default class DetectUserLocaleMiddleware {
  static {
    RequestValidator.messagesProvider = (ctx) => ctx.i18n.createMessagesProvider()
  }

  protected getRequestLocale(ctx: HttpContext) {
    const segment = ctx.request.url().split('/')[1]?.toLowerCase()
    if (!segment || segment === i18nManager.defaultLocale) return i18nManager.defaultLocale
    return i18nManager.supportedLocales().includes(segment) ? segment : i18nManager.defaultLocale
  }

  async handle(ctx: HttpContext, next: NextFn) {
    ctx.i18n = i18nManager.locale(this.getRequestLocale(ctx) || i18nManager.defaultLocale)
    ctx.containerResolver.bindValue(I18n, ctx.i18n)

    if ('view' in ctx) {
      const activeLocale = LOCALE_BY_CODE[ctx.i18n.locale as AppLocale] ?? LOCALES[0]
      ctx.view.share({ i18n: ctx.i18n, locale: activeLocale, locales: LOCALES })
    }
    return next()
  }
}

declare module '@adonisjs/core/http' {
  export interface HttpContext {
    i18n: I18n
  }
}
