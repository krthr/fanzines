import type { AppLocale } from '#values/locales'
import type { SupportSource, SupportTopic } from '#values/support'

export interface SupportMessageSubmission {
  topic: SupportTopic
  email: string
  name?: string
  message: string
  locale: AppLocale
  source?: SupportSource
  userId?: number
  pageUrl: string
}

export interface SupportTicketResult {
  ticketId: string
  messageId: string | null
}

export interface CachedConversationsToken {
  cacheKey: string
  token: string
  expiresAt: number
}
