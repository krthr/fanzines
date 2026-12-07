import type { HttpContext } from '@adonisjs/core/http'
import i18nManager from '@adonisjs/i18n/services/main'
import { urlFor } from '@adonisjs/core/services/url_builder'
import User from '#models/user'
import { DEFAULT_LOCALE, LOCALE_BY_CODE, type AppLocale } from '#values/locales'
import type { SocialProvider } from '#values/social_providers'

// flow-allow flow-cruddy-controllers: social-identity.md prescribes redirect and callback actions on SocialAuthController for the OAuth round-trip
export default class SocialAuthController {
  async redirect({ ally, auth, params, request, session }: HttpContext) {
    const provider = params.provider as SocialProvider

    if (auth.user) {
      session.put('oauth_state', { userId: auth.user.id })
    }

    session.put('redirect.previousUrl', request.getPreviousUrl([]))
    return ally.use(provider).redirect()
  }

  async callback({ ally, auth, params, response, session }: HttpContext) {
    const provider = params.provider as SocialProvider
    const storedLocale = session.pull('auth_locale')
    const authLocale: AppLocale =
      typeof storedLocale === 'string' && storedLocale in LOCALE_BY_CODE
        ? (storedLocale as AppLocale)
        : DEFAULT_LOCALE
    const activeI18n = i18nManager.locale(authLocale)

    const social = ally.use(provider)

    if (social.accessDenied()) {
      session.flash('error', activeI18n.t('auth.errors.accessDenied'))
      if (authLocale === DEFAULT_LOCALE) {
        return response.redirect().toRoute('sessions.create')
      }

      return response.redirect().toRoute('localized.sessions.create', { locale: authLocale })
    }

    if (social.stateMisMatch()) {
      session.flash('error', activeI18n.t('auth.errors.stateMismatch'))
      if (authLocale === DEFAULT_LOCALE) {
        return response.redirect().toRoute('sessions.create')
      }

      return response.redirect().toRoute('localized.sessions.create', { locale: authLocale })
    }

    if (social.hasError()) {
      session.flash('error', activeI18n.t('auth.errors.providerError'))
      if (authLocale === DEFAULT_LOCALE) {
        return response.redirect().toRoute('sessions.create')
      }

      return response.redirect().toRoute('localized.sessions.create', { locale: authLocale })
    }

    const socialUser = await social.user()
    const oauthState = session.pull('oauth_state')

    if (oauthState?.userId) {
      const user = auth.getUserOrFail()
      if (user.id !== oauthState.userId) {
        session.flash('error', activeI18n.t('auth.errors.linkFailed'))
        if (authLocale === DEFAULT_LOCALE) {
          return response.redirect().toRoute('home')
        }

        return response.redirect().toRoute('localized.home', { locale: authLocale })
      }

      await user.linkSocialIdentity(provider, socialUser)
      session.flash('success', activeI18n.t('auth.flash.linked', { provider }))
      if (authLocale === DEFAULT_LOCALE) {
        return response.redirect().toRoute('home')
      }

      return response.redirect().toRoute('localized.home', { locale: authLocale })
    }

    const result = await User.resolveSocialIdentity(provider, socialUser, {
      onNewUser: async (trx) => {
        if (socialUser.emailVerificationState !== 'verified') {
          return { status: 'email_unverified' as const }
        }

        const user = await User.create(
          {
            fullName: socialUser.name ?? socialUser.nickName ?? null,
            email: socialUser.email!,
          },
          { client: trx }
        )
        await user.linkSocialIdentity(provider, socialUser)
        return { status: 'signup' as const, user }
      },
    })

    const homeUrl =
      authLocale === DEFAULT_LOCALE
        ? urlFor('home')
        : urlFor('localized.home', { locale: authLocale })

    switch (result.status) {
      case 'linked':
      case 'signup':
        await auth.use('web').login(result.user)
        response.cookie('last_login_method', provider, { maxAge: '90d' })
        return response.redirect().withQs(false).toIntended(homeUrl)

      case 'email_unverified':
        session.flash('error', activeI18n.t('auth.errors.unverifiedEmail'))
        if (authLocale === DEFAULT_LOCALE) {
          return response.redirect().toRoute('sessions.create')
        }

        return response.redirect().toRoute('localized.sessions.create', { locale: authLocale })

      case 'link_required':
        session.flash('error', activeI18n.t('auth.errors.emailCollision'))
        if (authLocale === DEFAULT_LOCALE) {
          return response.redirect().toRoute('sessions.create')
        }

        return response.redirect().toRoute('localized.sessions.create', { locale: authLocale })
    }
  }
}
