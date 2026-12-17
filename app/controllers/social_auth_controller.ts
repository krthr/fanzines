import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'
import type { HttpContext } from '@adonisjs/core/http'
import i18nManager from '@adonisjs/i18n/services/main'
import { urlFor } from '@adonisjs/core/services/url_builder'
import User from '#models/user'
import { redirectSocialAuthValidator } from '#validators/social_auth'
import { DEFAULT_LOCALE, LOCALE_BY_CODE, type AppLocale } from '#values/locales'
import type { SocialProvider } from '#values/social_providers'
import type { CheckoutPlanChoice } from '../../types/billing.js'

// flow-allow flow-cruddy-controllers: social-identity.md prescribes redirect and callback actions on SocialAuthController for the OAuth round-trip
export default class SocialAuthController {
  async redirect({ ally, auth, i18n, params, request, response, session }: HttpContext) {
    // A new sign-in replaces any abandoned Google round-trip.
    session.forget('auth_pro_intent')
    session.forget('auth_editor_intent')
    const locale: AppLocale =
      i18n.locale in LOCALE_BY_CODE ? (i18n.locale as AppLocale) : DEFAULT_LOCALE

    if (auth.user) {
      const target =
        locale === DEFAULT_LOCALE
          ? (['home', {}] as const)
          : (['localized.home', { locale }] as const)
      return response
        .redirect()
        .withQs(false)
        .toRoute(...target)
    }

    const payload = await request.validateUsing(redirectSocialAuthValidator)
    const targetLocale: AppLocale =
      payload.locale && payload.locale in LOCALE_BY_CODE ? payload.locale : locale
    const localizedUrl = (name: 'editor' | 'zines.index') =>
      targetLocale === DEFAULT_LOCALE
        ? urlFor(name)
        : urlFor(`localized.${name}`, { locale: targetLocale })

    if (payload.next === 'editor' || payload.next === 'zines') {
      if (payload.next === 'editor') session.put('auth_editor_intent', true)
      session.put('auth_locale', targetLocale)
      session.setIntendedUrl(localizedUrl(payload.next === 'editor' ? 'editor' : 'zines.index'))
    } else if (payload.plan) {
      session.clearIntendedUrl()
      session.put('auth_pro_intent', { plan: payload.plan, locale: targetLocale })
    }

    const provider = params.provider as SocialProvider
    session.put('redirect.previousUrl', request.getPreviousUrl([]))
    return ally.use(provider).redirect()
  }

  async callback({ ally, auth, params, response, session }: HttpContext) {
    const provider = params.provider as SocialProvider
    const editorIntent = session.pull('auth_editor_intent')
    const proIntent: { plan: CheckoutPlanChoice; locale: AppLocale } | undefined =
      session.pull('auth_pro_intent')
    // Login and signup pages in other tabs can change the default auth locale.
    const fallbackLocale = session.pull('auth_locale')
    const storedLocale = proIntent?.locale ?? fallbackLocale
    const authLocale: AppLocale =
      typeof storedLocale === 'string' && storedLocale in LOCALE_BY_CODE
        ? (storedLocale as AppLocale)
        : DEFAULT_LOCALE
    const activeI18n = i18nManager.locale(authLocale)

    const routeFor = (name: 'sessions.create' | 'home' | 'pro_pages.show') =>
      authLocale === DEFAULT_LOCALE
        ? ([name, {}] as const)
        : ([`localized.${name}`, { locale: authLocale }] as const)
    const failLogin = (errorKey: string) => {
      session.forget('redirect.previousUrl')
      session.flash('error', activeI18n.t(errorKey))
      return response
        .redirect()
        .withQs(false)
        .toRoute(...routeFor('sessions.create'))
    }

    if (auth.user) {
      session.forget('redirect.previousUrl')
      return response
        .redirect()
        .withQs(false)
        .toRoute(...routeFor('home'))
    }

    const social = ally.use(provider)
    if (social.accessDenied()) {
      logger.info({ provider }, 'Social sign-in cancelled by user')
      return failLogin('auth.errors.accessDenied')
    }
    if (social.stateMisMatch()) {
      logger.warn({ provider }, 'Social sign-in rejected due to OAuth state mismatch')
      return failLogin('auth.errors.stateMismatch')
    }
    if (social.hasError()) {
      logger.warn(
        { provider, providerError: social.getError() },
        'Social sign-in failed with OAuth provider error'
      )
      return failLogin('auth.errors.providerError')
    }

    const socialUser = await social.user()
    const result = await User.resolveSocialIdentity(provider, socialUser, {
      onNewUser: async (trx) => {
        if (socialUser.emailVerificationState !== 'verified') {
          return { status: 'email_unverified' as const }
        }
        const user = await User.create(
          {
            fullName: socialUser.name ?? socialUser.nickName ?? null,
            email: socialUser.email!.toLowerCase(),
          },
          { client: trx }
        )
        await user.linkSocialIdentity(provider, socialUser)
        return { status: 'signup' as const, user }
      },
    })

    if (result.status === 'email_unverified') {
      logger.warn({ provider }, 'Social sign-in rejected due to unverified email')
      return failLogin('auth.errors.unverifiedEmail')
    }
    if (result.status === 'link_required') {
      logger.warn({ provider }, 'Social sign-in rejected due to unlinked existing account')
      return failLogin('auth.errors.emailCollision')
    }

    // Only callback errors need the pre-OAuth referrer. Leaving it overrides the next redirect().back().
    session.forget('redirect.previousUrl')
    await auth.use('web').login(result.user)
    if (editorIntent) session.flash('editorSignIn', true)
    response.cookie('last_login_method', provider, { maxAge: '90d' })
    const posthog = await app.container.make('posthog')
    posthog?.capture({
      distinctId: String(result.user.id),
      event: result.status === 'signup' ? 'user_signed_up' : 'user_logged_in',
      properties: { app: 'fanzines', surface: 'server', provider, locale: authLocale },
      options: { process_person_profile: true },
    })

    if (proIntent) {
      session.flash('selectedProPlan', proIntent.plan)
      return response
        .redirect()
        .withQs(false)
        .toRoute(...routeFor('pro_pages.show'))
    }

    const homeUrl =
      authLocale === DEFAULT_LOCALE
        ? urlFor('home')
        : urlFor('localized.home', { locale: authLocale })
    return response.redirect().withQs(false).toIntended(homeUrl)
  }
}
