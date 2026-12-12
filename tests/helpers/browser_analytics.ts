import { EventEmitter, once } from 'node:events'
import { gunzipSync } from 'node:zlib'
import { getActiveTest } from '@japa/runner'
import type { BrowserContext } from 'playwright'
import posthogConfig from '#config/posthog'

export async function captureBrowserAnalytics(browserContext: BrowserContext) {
  await browserContext.route('**/sw.js*', (route) => route.abort())
  const events: { event: string; properties: Record<string, unknown> }[] = []
  const batches = new EventEmitter()
  async function received(name: string) {
    const signal = AbortSignal.timeout(15000)
    while (!events.some((item) => item.event === name)) await once(batches, 'batch', { signal })
    return events.find((item) => item.event === name)!.properties
  }

  const original = { ...posthogConfig }
  // The browser may send a beacon after navigation. Intercept the proxy's
  // upstream fetch so these requests are also confined to the test.
  const originalFetch = globalThis.fetch
  const host = 'https://posthog.invalid'
  globalThis.fetch = async (input, init) => {
    if (!String(input).startsWith(host + '/')) return originalFetch(input, init)
    const url = new URL(String(input))
    const body = init?.body
    if (!Buffer.isBuffer(body) || !url.pathname.endsWith('/e/')) return Response.json({})

    const data = (body[0] === 0x1f ? gunzipSync(body) : body).toString()
    // On unload the SDK can send a bare base64 beacon instead of a JSON request.
    const json =
      url.searchParams.get('compression') === 'base64'
        ? Buffer.from(new URLSearchParams(data).get('data') ?? data, 'base64').toString()
        : data
    const { batch } = JSON.parse(json)
    events.push(...batch)
    batches.emit('batch')
    return Response.json({})
  }
  posthogConfig.projectToken = 'phc_test'
  posthogConfig.host = host
  posthogConfig.assetsHost = host

  getActiveTest()!.cleanup(() => {
    globalThis.fetch = originalFetch
    Object.assign(posthogConfig, original)
  })
  return { events, received }
}
