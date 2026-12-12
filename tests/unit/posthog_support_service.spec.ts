import { test } from '@japa/runner'
import posthogConfig from '#config/posthog'
import PosthogSupportService from '#services/posthog_support_service'
import { interceptPosthogSupport } from '#tests/helpers/posthog_support'

test.group('PosthogSupportService', () => {
  test('reports unconfigured and returns null without calling fetch when PostHog is disabled', async ({
    assert,
    cleanup,
  }) => {
    const originalConfig = { ...posthogConfig }
    const originalFetch = globalThis.fetch
    let fetchCalled = false

    cleanup(() => {
      Object.assign(posthogConfig, originalConfig)
      globalThis.fetch = originalFetch
      PosthogSupportService.clearTokenCache()
    })

    posthogConfig.projectToken = ''
    posthogConfig.conversationsToken = ''
    posthogConfig.host = ''
    globalThis.fetch = (async () => {
      fetchCalled = true
      return Response.json({})
    }) as typeof fetch

    const service = new PosthogSupportService()
    assert.isFalse(service.isConfigured())

    const result = await service.submitMessage({
      topic: 'export',
      email: 'maker@example.com',
      message: 'My A4 PDF margins look slightly cropped on Safari.',
      locale: 'en',
      pageUrl: 'https://fanzines.app/en/support?topic=export',
    })

    assert.isNull(result)
    assert.isFalse(fetchCalled)
  })

  test('discovers and caches the conversations token from remote config and posts a support ticket', async ({
    assert,
  }) => {
    const captured = interceptPosthogSupport({
      conversationsToken: 'conv_tok_live_123',
    })

    const service = new PosthogSupportService()
    assert.isTrue(service.isConfigured())

    const first = await service.submitMessage({
      topic: 'export',
      email: 'maker@example.com',
      name: 'Ada Zine',
      message: 'The print dialog scales my A4 sheet down on Firefox.',
      locale: 'en',
      source: 'editor',
      userId: 42,
      pageUrl: 'https://fanzines.app/en/support?topic=export&from=editor',
    })

    const second = await service.submitMessage({
      topic: 'idea',
      email: 'guest@example.com',
      message: 'Would love a half-letter imposition guide someday.',
      locale: 'es',
      pageUrl: 'https://fanzines.app/support?topic=idea',
    })

    assert.deepEqual(first, { ticketId: 'ticket_1', messageId: 'msg_1' })
    assert.deepEqual(second, { ticketId: 'ticket_2', messageId: 'msg_2' })
    assert.equal(captured.configFetches, 1)
    assert.lengthOf(captured.tickets, 2)

    assert.equal(captured.tickets[0].conversationsToken, 'conv_tok_live_123')
    assert.equal(captured.tickets[0].body.distinct_id, '42')
    assert.isNull(captured.tickets[0].body.ticket_id)
    assert.deepEqual(captured.tickets[0].body.traits, {
      name: 'Ada Zine',
      email: 'maker@example.com',
    })
    assert.deepEqual(captured.tickets[0].body.session_context, {
      current_url: 'https://fanzines.app/en/support?topic=export&from=editor',
    })
    assert.include(
      String(captured.tickets[0].body.message),
      '[Topic: Printing, PDF & exports | Locale: en | From: editor | Account: signed-in]'
    )

    assert.isTrue(String(captured.tickets[1].body.distinct_id).startsWith('support_'))
    assert.deepEqual(captured.tickets[1].body.traits, {
      name: null,
      email: 'guest@example.com',
    })
    assert.include(
      String(captured.tickets[1].body.message),
      '[Topic: Feedback or idea | Locale: es | Account: guest]'
    )
  })

  test('uses explicit POSTHOG_CONVERSATIONS_TOKEN without fetching remote config', async ({
    assert,
  }) => {
    const captured = interceptPosthogSupport({
      explicitEnvToken: 'conv_env_override_token',
    })

    const service = new PosthogSupportService()
    const result = await service.submitMessage({
      topic: 'billing',
      email: 'pro@example.com',
      message: 'Need an invoice with my VAT number for Pro Annual.',
      locale: 'fr',
      source: 'pro',
      pageUrl: 'https://fanzines.app/fr/support?topic=billing&from=pro',
    })

    assert.deepEqual(result, { ticketId: 'ticket_1', messageId: 'msg_1' })
    assert.equal(captured.configFetches, 0)
    assert.equal(captured.tickets[0].conversationsToken, 'conv_env_override_token')
  })

  test('returns null when PostHog Support is disabled in remote config', async ({ assert }) => {
    const captured = interceptPosthogSupport({
      conversationsEnabled: false,
    })

    const service = new PosthogSupportService()
    const result = await service.submitMessage({
      topic: 'bug',
      email: 'maker@example.com',
      message: 'Something went wrong while exporting my zine.',
      locale: 'en',
      pageUrl: 'https://fanzines.app/en/support?topic=bug',
    })

    assert.isNull(result)
    assert.equal(captured.configFetches, 1)
    assert.lengthOf(captured.tickets, 0)
  })

  test('returns null and invalidates token cache when upstream returns 401 or fails', async ({
    assert,
  }) => {
    const captured = interceptPosthogSupport({
      messageStatus: 401,
    })

    const service = new PosthogSupportService()
    const first = await service.submitMessage({
      topic: 'save',
      email: 'maker@example.com',
      message: 'Cloud save stalled after uploading a photo.',
      locale: 'en',
      pageUrl: 'https://fanzines.app/en/support?topic=save',
    })
    const second = await service.submitMessage({
      topic: 'save',
      email: 'maker@example.com',
      message: 'Retrying after the first unauthorized error.',
      locale: 'en',
      pageUrl: 'https://fanzines.app/en/support?topic=save',
    })

    assert.isNull(first)
    assert.isNull(second)
    assert.equal(captured.configFetches, 2)
  })

  test('returns null when PostHog Support network request throws', async ({ assert }) => {
    interceptPosthogSupport({ failNetwork: true })

    const service = new PosthogSupportService()
    const result = await service.submitMessage({
      topic: 'other',
      email: 'maker@example.com',
      message: 'Please delete my account and associated cloud zines.',
      locale: 'pt-br',
      pageUrl: 'https://fanzines.app/pt-br/support?topic=other',
    })

    assert.isNull(result)
  })
})
