import string from '@adonisjs/core/helpers/string'
import logger from '@adonisjs/core/services/logger'
import posthogConfig from '#config/posthog'
import { SUPPORT_TOPIC_LABELS } from '#values/support'
import type {
  CachedConversationsToken,
  SupportMessageSubmission,
  SupportTicketResult,
} from '../../types/support.js'

const REQUEST_TIMEOUT_MS = 10_000
const REMOTE_CONFIG_CACHE_TTL_MS = 5 * 60 * 1000

export default class PosthogSupportService {
  static #cachedToken: CachedConversationsToken | null = null

  static clearTokenCache() {
    PosthogSupportService.#cachedToken = null
  }

  isConfigured(): boolean {
    if (!posthogConfig.host) {
      return false
    }

    return Boolean(posthogConfig.conversationsToken || posthogConfig.projectToken)
  }

  async submitMessage(input: SupportMessageSubmission): Promise<SupportTicketResult | null> {
    if (!this.isConfigured()) {
      return null
    }

    const token = await this.#resolveConversationsToken()
    if (!token) {
      return null
    }

    const endpoint = `${posthogConfig.host.replace(/\/+$/, '')}/api/conversations/v1/widget/message`
    const payload = {
      widget_session_id: string.uuid(),
      distinct_id: input.userId !== undefined ? String(input.userId) : `support_${string.uuid()}`,
      message: this.#formatMessage(input),
      traits: {
        name: input.name || null,
        email: input.email,
      },
      ticket_id: null,
      session_context: {
        current_url: input.pageUrl,
      },
    }

    let response: Response
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'X-Conversations-Token': token,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch (error) {
      logger.warn({ err: error }, 'PostHog Support message request failed')
      return null
    }

    if (response.status !== 200 && response.status !== 201) {
      logger.warn(
        { status: response.status, topic: input.topic },
        'PostHog Support rejected support message'
      )
      if (response.status === 401 || response.status === 403) {
        PosthogSupportService.clearTokenCache()
      }
      return null
    }

    const rawBody = await response.json().catch(() => null)
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      logger.warn('PostHog Support returned an unexpected response payload')
      return null
    }

    const body = rawBody as Record<string, unknown>
    if (typeof body.ticket_id !== 'string') {
      logger.warn('PostHog Support returned an unexpected response payload')
      return null
    }

    return {
      ticketId: body.ticket_id,
      messageId: typeof body.message_id === 'string' ? body.message_id : null,
    }
  }

  #formatMessage(input: SupportMessageSubmission): string {
    const metadata = [`Topic: ${SUPPORT_TOPIC_LABELS[input.topic]}`, `Locale: ${input.locale}`]
    if (input.source) {
      metadata.push(`From: ${input.source}`)
    }
    metadata.push(input.userId !== undefined ? 'Account: signed-in' : 'Account: guest')

    return `[${metadata.join(' | ')}]\n\n${input.message}`
  }

  async #resolveConversationsToken(): Promise<string | null> {
    if (posthogConfig.conversationsToken) {
      return posthogConfig.conversationsToken
    }

    const projectToken = posthogConfig.projectToken
    const assetsBase = (posthogConfig.assetsHost || posthogConfig.host).replace(/\/+$/, '')
    if (!projectToken || !assetsBase) {
      return null
    }

    const cacheKey = `${projectToken}|${assetsBase}`
    const cached = PosthogSupportService.#cachedToken
    if (cached && cached.cacheKey === cacheKey && cached.expiresAt > Date.now()) {
      return cached.token
    }

    let response: Response
    try {
      response = await fetch(`${assetsBase}/array/${encodeURIComponent(projectToken)}/config`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch (error) {
      logger.warn({ err: error }, 'PostHog Support remote config fetch failed')
      return null
    }

    if (!response.ok) {
      logger.warn({ status: response.status }, 'PostHog Support remote config returned an error')
      return null
    }

    const body = await response.json().catch(() => null)
    const conversations =
      body && typeof body === 'object' ? (body as Record<string, unknown>).conversations : null
    if (
      !conversations ||
      typeof conversations !== 'object' ||
      (conversations as Record<string, unknown>).enabled !== true ||
      typeof (conversations as Record<string, unknown>).token !== 'string'
    ) {
      return null
    }

    const token = ((conversations as Record<string, unknown>).token as string).trim()
    if (!token) {
      return null
    }

    PosthogSupportService.#cachedToken = {
      cacheKey,
      token,
      expiresAt: Date.now() + REMOTE_CONFIG_CACHE_TTL_MS,
    }

    return token
  }
}
