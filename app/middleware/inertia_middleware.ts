import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import i18nManager from '@adonisjs/i18n/services/main'
import BaseInertiaMiddleware from '@adonisjs/inertia/inertia_middleware'
import UserTransformer from '#transformers/user_transformer'
import posthogConfig from '#config/posthog'
import { permissions, type PermissionKey } from '#start/permissions'
import { DEFAULT_LOCALE, LOCALES, LOCALE_BY_CODE, type AppLocale } from '#values/locales'
import type { CheckoutPlanChoice } from '../../types/billing.js'

const SCOPED_TRANSLATIONS: ReadonlyArray<[string, ReadonlySet<string>]> = [
  ['legal.', new Set(['privacy', 'terms', 'localized.privacy', 'localized.terms'])],
  ['templates.', new Set(['templates', 'localized.templates'])],
  ['guide.', new Set(['guide', 'localized.guide'])],
  ['pro.', new Set(['pro_pages.show', 'localized.pro_pages.show'])],
  ['support.', new Set(['support_messages.create', 'localized.support_messages.create'])],
  [
    'admin.',
    new Set([
      'admin_zine_publications.index',
      'admin_users.index',
      'admin_zines.index',
      'admin_zines.show',
    ]),
  ],
]

export default class InertiaMiddleware extends BaseInertiaMiddleware {
  share(ctx: HttpContext) {
    // Pages like 404 can render before session middleware hydrates HttpContext.
    const { auth, i18n, request, route } = ctx as Partial<HttpContext>
    const activeI18n = i18n ?? i18nManager.locale()
    const locale: AppLocale =
      activeI18n.locale in LOCALE_BY_CODE ? (activeI18n.locale as AppLocale) : DEFAULT_LOCALE
    const routeName = typeof route?.name === 'string' ? route.name : ''
    const excludedPrefixes = SCOPED_TRANSLATIONS.filter(([, routes]) => !routes.has(routeName)).map(
      ([prefix]) => prefix
    )

    const rawTranslations: Record<string, string> = {
      ...activeI18n.fallbackTranslations,
      ...activeI18n.localeTranslations,
    }
    const translations = Object.fromEntries(
      Object.entries(rawTranslations).filter(
        ([key]) => !excludedPrefixes.some((prefix) => key.startsWith(prefix))
      )
    )

    return {
      errors: ctx.inertia.always(this.getValidationErrors(ctx)),
      lastLoginMethod: ctx.inertia.always(
        request?.cookie('last_login_method') as string | undefined
      ),
      locale: ctx.inertia.always(locale),
      locales: ctx.inertia.once(() => [...LOCALES]),
      posthog: ctx.inertia.once(() =>
        posthogConfig.projectToken && posthogConfig.host
          ? {
              projectToken: posthogConfig.projectToken,
              ...(app.inTest ? { captureTestEvents: true } : {}),
              ...(posthogConfig.creatorSurveys ? { creatorSurveys: true } : {}),
              host: posthogConfig.proxyPath,
              uiHost: posthogConfig.uiHost,
            }
          : undefined
      ),
      translations: ctx.inertia.always(translations),
      user: ctx.inertia.always(auth?.user ? UserTransformer.transform(auth.user) : undefined),
      userPermissions: ctx.inertia.once(
        async () => {
          if (!auth?.user) return [] as PermissionKey[]
          const access = await permissions.createAccessFor(auth.user)
          return access.permissions() as PermissionKey[]
        },
        { key: `userPermissions:${auth?.user?.id ?? 'guest'}` }
      ),
    }
  }

  flash(ctx: HttpContext) {
    const flash = (ctx as Partial<HttpContext>).session?.flashMessages
    return {
      success: flash?.get('success') as string | undefined,
      error: flash?.get('error') as string | undefined,
      selectedProPlan: flash?.get('selectedProPlan') as CheckoutPlanChoice | undefined,
      editorSignIn: flash?.get('editorSignIn') as true | undefined,
      supportSubmitted: flash?.get('supportSubmitted') as true | undefined,
      supportUnavailable: flash?.get('supportUnavailable') as true | undefined,
    }
  }

  async handle(ctx: HttpContext, next: NextFn) {
    await this.init(ctx)
    if ('view' in ctx) ctx.view.share({ serviceWorkerUrl: app.inDev ? null : '/sw.js' })
    const output = await next()
    this.dispose(ctx)
    return output
  }
}

declare module '@adonisjs/inertia/types' {
  type MiddlewareSharedProps = InferSharedProps<InertiaMiddleware>
  export interface SharedProps extends MiddlewareSharedProps {}
}
