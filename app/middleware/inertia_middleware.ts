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

const LEGAL_ROUTES = new Set(['privacy', 'terms', 'localized.privacy', 'localized.terms'])
const TEMPLATES_ROUTES = new Set(['templates', 'localized.templates'])
const GUIDE_ROUTES = new Set(['guide', 'localized.guide'])
const PRO_ROUTES = new Set(['pro_pages.show', 'localized.pro_pages.show'])
const SUPPORT_ROUTES = new Set(['support_messages.create', 'localized.support_messages.create'])
const ADMIN_ROUTES = new Set([
  'admin_zine_publications.index',
  'admin_users.index',
  'admin_zines.index',
  'admin_zines.show',
])

export default class InertiaMiddleware extends BaseInertiaMiddleware {
  share(ctx: HttpContext) {
    /**
     * The share method is called everytime an Inertia page is rendered. In
     * certain cases, a page may get rendered before the session middleware
     * is executed. For example: During a 404 request.
     *
     * In that case, we must always assume that HttpContext is not fully hydrated
     * with all the properties
     */
    const { auth, i18n, request, route } = ctx as Partial<HttpContext>

    const activeI18n = i18n ?? i18nManager.locale()
    const locale: AppLocale =
      activeI18n.locale in LOCALE_BY_CODE ? (activeI18n.locale as AppLocale) : DEFAULT_LOCALE
    const includeLegal = typeof route?.name === 'string' && LEGAL_ROUTES.has(route.name)
    const includeTemplates = typeof route?.name === 'string' && TEMPLATES_ROUTES.has(route.name)
    const includeGuide = typeof route?.name === 'string' && GUIDE_ROUTES.has(route.name)
    const includePro = typeof route?.name === 'string' && PRO_ROUTES.has(route.name)
    const includeSupport = typeof route?.name === 'string' && SUPPORT_ROUTES.has(route.name)
    const includeAdmin = typeof route?.name === 'string' && ADMIN_ROUTES.has(route.name)
    const rawTranslations: Record<string, string> = {
      ...activeI18n.fallbackTranslations,
      ...activeI18n.localeTranslations,
    }
    const translations = Object.fromEntries(
      Object.entries(rawTranslations).filter(([key]) => {
        if (!includeLegal && key.startsWith('legal.')) return false
        if (!includeTemplates && key.startsWith('templates.')) return false
        if (!includeGuide && key.startsWith('guide.')) return false
        if (!includePro && key.startsWith('pro.')) return false
        if (!includeSupport && key.startsWith('support.')) return false
        if (!includeAdmin && key.startsWith('admin.')) return false
        return true
      })
    )

    /**
     * Data shared with all Inertia pages.
     */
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
          if (!auth?.user) {
            return [] as PermissionKey[]
          }

          const access = await permissions.createAccessFor(auth.user)
          return access.permissions() as PermissionKey[]
        },
        { key: `userPermissions:${auth?.user?.id ?? 'guest'}` }
      ),
    }
  }

  flash(ctx: HttpContext) {
    /**
     * Flash messages travel in the dedicated `flash` field of the page
     * object instead of props, and the client strips them from history
     * state so they never reappear when navigating back.
     */
    const { session } = ctx as Partial<HttpContext>

    const success: string | undefined = session?.flashMessages.get('success')
    const error: string | undefined = session?.flashMessages.get('error')
    const selectedProPlan: CheckoutPlanChoice | undefined =
      session?.flashMessages.get('selectedProPlan')

    const editorSignIn = session?.flashMessages.get('editorSignIn') as true | undefined
    const supportSubmitted = session?.flashMessages.get('supportSubmitted') as true | undefined
    const supportUnavailable = session?.flashMessages.get('supportUnavailable') as true | undefined
    return {
      success,
      error,
      selectedProPlan,
      editorSignIn,
      supportSubmitted,
      supportUnavailable,
    }
  }

  async handle(ctx: HttpContext, next: NextFn) {
    await this.init(ctx)
    if ('view' in ctx) {
      ctx.view.share({ serviceWorkerUrl: app.inDev ? null : '/sw.js' })
    }

    const output = await next()
    this.dispose(ctx)

    return output
  }
}

declare module '@adonisjs/inertia/types' {
  type MiddlewareSharedProps = InferSharedProps<InertiaMiddleware>
  export interface SharedProps extends MiddlewareSharedProps {}
}
