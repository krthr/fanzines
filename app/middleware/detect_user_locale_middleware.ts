import { I18n } from '@adonisjs/i18n'
import i18nManager from '@adonisjs/i18n/services/main'
import type { NextFn } from '@adonisjs/core/types/http'
import { type HttpContext, RequestValidator } from '@adonisjs/core/http'
import { LOCALES, LOCALE_BY_CODE, type AppLocale } from '#values/locales'

/**
 * The "DetectUserLocaleMiddleware" middleware uses i18n service to share
 * a request specific i18n object with the HTTP Context
 */
export default class DetectUserLocaleMiddleware {
  /**
   * Using i18n for validation messages. Applicable to only
   * "request.validateUsing" method calls
   */
  static {
    RequestValidator.messagesProvider = (ctx) => {
      return ctx.i18n.createMessagesProvider()
    }
  }

  /**
   * Detects the active locale from the URL prefix (e.g. `/en`, `/fr`, `/pt-br`),
   * falling back to the configured default locale for unprefixed routes.
   */
  protected getRequestLocale(ctx: HttpContext) {
    const segment = ctx.request.url().split('/')[1]?.toLowerCase()
    if (!segment || segment === i18nManager.defaultLocale) {
      return i18nManager.defaultLocale
    }

    return i18nManager.supportedLocales().includes(segment) ? segment : i18nManager.defaultLocale
  }

  async handle(ctx: HttpContext, next: NextFn) {
    /**
     * Finding user language
     */
    const language = this.getRequestLocale(ctx)

    /**
     * Assigning i18n property to the HTTP context
     */
    ctx.i18n = i18nManager.locale(language || i18nManager.defaultLocale)

    /**
     * Binding I18n class to the request specific instance of it.
     * Doing so will allow IoC container to resolve an instance
     * of request specific i18n object when I18n class is
     * injected somewhere.
     */
    ctx.containerResolver.bindValue(I18n, ctx.i18n)

    /**
     * Sharing request specific instance of i18n and locale metadata with edge templates.
     */
    if ('view' in ctx) {
      const activeLocale = LOCALE_BY_CODE[ctx.i18n.locale as AppLocale] ?? LOCALES[0]
      ctx.view.share({
        i18n: ctx.i18n,
        locale: activeLocale,
        locales: LOCALES,
      })
    }

    return next()
  }
}

/**
 * Notify TypeScript about i18n property
 */
declare module '@adonisjs/core/http' {
  export interface HttpContext {
    i18n: I18n
  }
}
