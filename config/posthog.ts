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

const posthogConfig = {
  projectToken: env.get('POSTHOG_PROJECT_TOKEN')?.trim() ?? '',
  projectId: env.get('POSTHOG_PROJECT_ID')?.trim() ?? '',
  supportApiKey: env.get('POSTHOG_SUPPORT_API_KEY'),
  supportEmailConfigId: env.get('POSTHOG_SUPPORT_EMAIL_CONFIG_ID')?.trim() ?? '',
  host: rawHost,
  proxyPath: '/ingest',
  creatorSurveys:
    env.get('NODE_ENV') === 'production' &&
    env.get('APP_ENV') === 'production' &&
    new URL(env.get('APP_URL')).origin === 'https://fanzines.app',
  assetsHost,
  uiHost,
}

export default posthogConfig
