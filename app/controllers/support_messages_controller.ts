import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import encryption from '@adonisjs/core/services/encryption'
import limiter from '@adonisjs/limiter/services/main'
import PosthogSupportService from '#services/posthog_support_service'
import { createSupportMessageValidator } from '#validators/support_message'
import { DEFAULT_LOCALE, LOCALE_BY_CODE, type AppLocale } from '#values/locales'
import {
  SUPPORT_SOURCE_SET,
  SUPPORT_TOPIC_SET,
  type SupportSource,
  type SupportTopic,
} from '#values/support'

const recipientLimiter = limiter.use({ requests: 5, duration: '15 minutes' })

@inject()
export default class SupportMessagesController {
  #support: PosthogSupportService

  constructor(support: PosthogSupportService) {
    this.#support = support
  }

  async create({ auth, inertia, request, response }: HttpContext) {
    if (auth.user) {
      inertia.encryptHistory()
      response.header('Cache-Control', 'private, no-store')
    }

    const rawTopic = request.input('topic')
    const rawFrom = request.input('from')
    const initialTopic: SupportTopic | null =
      typeof rawTopic === 'string' && SUPPORT_TOPIC_SET.has(rawTopic)
        ? (rawTopic as SupportTopic)
        : null
    const source: SupportSource | null =
      typeof rawFrom === 'string' && SUPPORT_SOURCE_SET.has(rawFrom)
        ? (rawFrom as SupportSource)
        : null

    return inertia.render('support', {
      initialTopic,
      source,
      supportAvailable: () => this.#support.isConfigured(),
    })
  }

  async store({ auth, i18n, request, response, session }: HttpContext) {
    const payload = await request.validateUsing(createSupportMessageValidator)
    const locale: AppLocale =
      i18n.locale in LOCALE_BY_CODE ? (i18n.locale as AppLocale) : DEFAULT_LOCALE

    if (payload.website?.trim()) {
      session.flash('supportSubmitted', true)
      if (locale === DEFAULT_LOCALE) {
        return response.redirect().toRoute('support_messages.create')
      }
      return response.redirect().toRoute('localized.support_messages.create', { locale })
    }

    const recipient = encryption.blindIndex(payload.email.toLowerCase(), 'support-recipient')
    await recipientLimiter.consume(`support_recipient_${recipient}`)

    const ticket = await this.#support.submitMessage({
      topic: payload.topic,
      email: payload.email,
      name: payload.name || undefined,
      message: payload.message,
      locale,
      source: payload.from,
      userId: auth.user?.id,
      subject: i18n.t('support.mailto.subject', {
        topic: i18n.t(`support.form.fields.topic.options.${payload.topic}`),
      }),
      acknowledgement: i18n.t('support.acknowledgement'),
    })

    if (!ticket) {
      session.flash('supportUnavailable', true)
      return response.redirect().back()
    }

    session.flash('supportSubmitted', true)
    if (locale === DEFAULT_LOCALE) {
      return response.redirect().toRoute('support_messages.create')
    }
    return response.redirect().toRoute('localized.support_messages.create', { locale })
  }
}
