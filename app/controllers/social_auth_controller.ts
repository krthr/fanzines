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
      const homeTarget =
        locale === DEFAULT_LOCALE
          ? (['home', {}] as const)
          : (['localized.home', { locale }] as const)

      return response
        .redirect()
        .withQs(false)
        .toRoute(...homeTarget)
    }

    const payload = await request.validateUsing(redirectSocialAuthValidator)
    const targetLocale: AppLocale =
      payload.locale && payload.locale in LOCALE_BY_CODE ? payload.locale : locale

    if (payload.next === 'editor') {
      session.put('auth_editor_intent', true)
      session.put('auth_locale', targetLocale)
      session.setIntendedUrl(
        targetLocale === DEFAULT_LOCALE
          ? urlFor('editor')
          : urlFor('localized.editor', { locale: targetLocale })
      )
    } else if (payload.next === 'zines') {
      session.put('auth_locale', targetLocale)
      session.setIntendedUrl(
        targetLocale === DEFAULT_LOCALE
          ? urlFor('zines.index')
          : urlFor('localized.zines.index', { locale: targetLocale })
      )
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

    const loginTarget =
      authLocale === DEFAULT_LOCALE
        ? (['sessions.create', {}] as const)
        : (['localized.sessions.create', { locale: authLocale }] as const)
    const homeTarget =
      authLocale === DEFAULT_LOCALE
        ? (['home', {}] as const)
        : (['localized.home', { locale: authLocale }] as const)

    if (auth.user) {
      return response
        .redirect()
        .withQs(false)
        .toRoute(...homeTarget)
    }

    const social = ally.use(provider)

    if (social.accessDenied()) {
      logger.info({ provider }, 'Social sign-in cancelled by user')
      session.flash('error', activeI18n.t('auth.errors.accessDenied'))
      return response
        .redirect()
        .withQs(false)
        .toRoute(...loginTarget)
    }

    if (social.stateMisMatch()) {
      logger.warn({ provider }, 'Social sign-in rejected due to OAuth state mismatch')
      session.flash('error', activeI18n.t('auth.errors.stateMismatch'))
      return response
        .redirect()
        .withQs(false)
        .toRoute(...loginTarget)
    }

    if (social.hasError()) {
      logger.warn(
        { provider, providerError: social.getError() },
        'Social sign-in failed with OAuth provider error'
      )
      session.flash('error', activeI18n.t('auth.errors.providerError'))
      return response
        .redirect()
        .withQs(false)
        .toRoute(...loginTarget)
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

    switch (result.status) {
      case 'linked':
      case 'signup': {
        await auth.use('web').login(result.user)
        if (editorIntent) session.flash('editorSignIn', true)
        response.cookie('last_login_method', provider, { maxAge: '90d' })
        const posthog = await app.container.make('posthog')
        if (posthog) {
          posthog.capture({
            distinctId: String(result.user.id),
            event: result.status === 'signup' ? 'user_signed_up' : 'user_logged_in',
            properties: {
              app: 'fanzines',
              surface: 'server',
              provider,
              locale: authLocale,
            },
            options: {
              process_person_profile: true,
            },
          })
        }
        if (proIntent) {
          session.flash('selectedProPlan', proIntent.plan)
          if (authLocale === DEFAULT_LOCALE) {
            return response.redirect().withQs(false).toRoute('pro_pages.show')
          }
          return response
            .redirect()
            .withQs(false)
            .toRoute('localized.pro_pages.show', { locale: authLocale })
        }

        const homeUrl =
          authLocale === DEFAULT_LOCALE
            ? urlFor('home')
            : urlFor('localized.home', { locale: authLocale })
        return response.redirect().withQs(false).toIntended(homeUrl)
      }

      case 'email_unverified':
        logger.warn({ provider }, 'Social sign-in rejected due to unverified email')
        session.flash('error', activeI18n.t('auth.errors.unverifiedEmail'))
        return response
          .redirect()
          .withQs(false)
          .toRoute(...loginTarget)

      case 'link_required':
        logger.warn({ provider }, 'Social sign-in rejected due to unlinked existing account')
        session.flash('error', activeI18n.t('auth.errors.emailCollision'))
        return response
          .redirect()
          .withQs(false)
          .toRoute(...loginTarget)
    }
  }
}
