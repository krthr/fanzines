import env from '#start/env'

const rawHost = env.get('POSTHOG_HOST')?.trim().replace(/\/+$/, '') ?? ''

let parsedHost: URL | null = null
if (rawHost) {
  try {
    parsedHost = new URL(rawHost)
  } catch {
    parsedHost = null
  }
}

const hostname = parsedHost?.hostname.toLowerCase() ?? ''
const origin = parsedHost?.origin ?? rawHost

const assetsHost = !rawHost
  ? ''
  : hostname === 'us.i.posthog.com'
    ? 'https://us-assets.i.posthog.com'
    : hostname === 'eu.i.posthog.com'
      ? 'https://eu-assets.i.posthog.com'
      : origin

const uiHost = !rawHost
  ? ''
  : hostname === 'us.i.posthog.com'
    ? 'https://us.posthog.com'
    : hostname === 'eu.i.posthog.com'
      ? 'https://eu.posthog.com'
      : origin

const PREVIEW_HOST_PATTERN = /^fanzines-pr-\d+\.fanzines\.app$/i
const LOCAL_HOST_PATTERN = /^(?:localhost|.+\.localhost|127\.0\.0\.1|0\.0\.0\.0|\[?::1\]?)$/i

const appUrl = new URL(env.get('APP_URL'))
const isProductionRuntime =
  env.get('NODE_ENV') === 'production' && (env.get('APP_ENV') ?? 'production') === 'production'

const posthogConfig = {
  projectToken: env.get('POSTHOG_PROJECT_TOKEN')?.trim() ?? '',
  host: rawHost,
  proxyPath: '/ingest',
  enabled:
    isProductionRuntime &&
    !PREVIEW_HOST_PATTERN.test(appUrl.hostname) &&
    !LOCAL_HOST_PATTERN.test(appUrl.hostname),
  allowTestTraffic: env.get('NODE_ENV') === 'test',
  trustCloudflareHeaders: env.get('TRUST_CLOUDFLARE_HEADERS') ?? false,
  creatorSurveys:
    env.get('NODE_ENV') === 'production' &&
    env.get('APP_ENV') === 'production' &&
    appUrl.origin === 'https://fanzines.app',
  assetsHost,
  uiHost,
  allowsRequestHost(requestHost: string | null | undefined): boolean {
    if (!this.projectToken || !this.host) {
      return false
    }

    if (!this.enabled && !this.allowTestTraffic) {
      return false
    }

    const host = requestHost?.trim() ?? ''
    if (host && PREVIEW_HOST_PATTERN.test(host)) {
      return false
    }

    if (!this.allowTestTraffic && host && LOCAL_HOST_PATTERN.test(host)) {
      return false
    }

    return true
  },
}

export default posthogConfig
