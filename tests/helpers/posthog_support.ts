import { getActiveTest } from '@japa/runner'
import posthogConfig from '#config/posthog'
import PosthogSupportService from '#services/posthog_support_service'
import type {
  CapturedSupportTicketRequest,
  InterceptPosthogSupportOptions,
} from '#tests/helpers/types'

export function interceptPosthogSupport(options: InterceptPosthogSupportOptions = {}) {
  const originalFetch = globalThis.fetch
  const originalConfig = { ...posthogConfig }
  const host = 'https://posthog.invalid'
  const tickets: CapturedSupportTicketRequest[] = []
  const counters = { configFetches: 0 }

  PosthogSupportService.clearTokenCache()
  posthogConfig.projectToken = 'phc_support_test'
  posthogConfig.conversationsToken = options.explicitEnvToken ?? ''
  posthogConfig.host = host
  posthogConfig.assetsHost = host

  globalThis.fetch = (async (input, init) => {
    const urlString = String(input)
    if (!urlString.startsWith(`${host}/`)) {
      return originalFetch(input, init)
    }

    if (options.failNetwork) {
      throw new Error('PostHog Support network unavailable')
    }

    const url = new URL(urlString)
    if (url.pathname.endsWith('/config')) {
      counters.configFetches += 1
      if (options.configStatus && options.configStatus !== 200) {
        return new Response('config error', { status: options.configStatus })
      }
      if (options.conversationsEnabled === false) {
        return Response.json({ conversations: false })
      }
      return Response.json({
        conversations: {
          enabled: true,
          token: options.conversationsToken ?? 'phc_conv_remote_token',
          widgetEnabled: false,
        },
      })
    }

    if (url.pathname === '/api/conversations/v1/widget/message') {
      const headers = new Headers(init?.headers)
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      tickets.push({
        url: urlString,
        conversationsToken: headers.get('x-conversations-token'),
        body,
      })

      const status = options.messageStatus ?? 201
      if (status !== 200 && status !== 201) {
        return Response.json({ error: 'upstream rejected' }, { status })
      }

      return Response.json(
        {
          ticket_id: `ticket_${tickets.length}`,
          message_id: `msg_${tickets.length}`,
          ticket_status: 'new',
          created_at: new Date().toISOString(),
          unread_count: 0,
        },
        { status }
      )
    }

    return Response.json({})
  }) as typeof fetch

  getActiveTest()!.cleanup(() => {
    globalThis.fetch = originalFetch
    Object.assign(posthogConfig, originalConfig)
    PosthogSupportService.clearTokenCache()
  })

  return {
    tickets,
    get configFetches() {
      return counters.configFetches
    },
  }
}

export function extractSessionCookies(res: Response): {
  cookieHeader: string
  xsrfToken: string
} {
  const pairs = res.headers
    .getSetCookie()
    .map((header) => header.split(';')[0])
    .filter((pair): pair is string => Boolean(pair))

  const xsrfPair = pairs.find((pair) => pair.startsWith('XSRF-TOKEN='))
  const xsrfToken = xsrfPair ? decodeURIComponent(xsrfPair.slice('XSRF-TOKEN='.length)) : ''

  return {
    cookieHeader: pairs.join('; '),
    xsrfToken,
  }
}
