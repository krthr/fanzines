import { HttpContext } from '@adonisjs/core/http'
import { defineConfig, destinations } from '@adonisjs/otel'
import posthogConfig from '#config/posthog'
import env from '#start/env'

const posthogToken = posthogConfig.projectToken
const posthogHost = posthogConfig.host
const hasPostHog = Boolean(posthogToken && posthogHost)
const hasCustomOtlp = Boolean(env.get('OTEL_EXPORTER_OTLP_ENDPOINT')?.trim())
const metricsEnabled = Boolean(env.get('OTEL_POSTHOG_METRICS_ENABLED'))

// Override the transport's raw URL attributes before sampling. Adonis adds the
// matched route pattern separately. Paths can contain private share IDs and keys,
// and even unfamiliar query parameters can be part of a signed URL.
const privateUrlAttributes = {
  'url.query': undefined,
  'url.path': undefined,
  'url.full': undefined,
  'http.url': undefined,
  'http.target': undefined,
}

const ignoredPosthogOrigins = new Set<string>()
for (const candidate of [posthogConfig.host, posthogConfig.assetsHost, posthogConfig.uiHost]) {
  if (!candidate) {
    continue
  }

  try {
    ignoredPosthogOrigins.add(new URL(candidate).origin)
  } catch {
    ignoredPosthogOrigins.add(candidate)
  }
}

export default defineConfig({
  enabled: env.get('NODE_ENV') !== 'test' && (hasPostHog || hasCustomOtlp),
  serviceName: env.get('APP_NAME')?.trim() || 'fanzines',
  serviceVersion:
    env.get('APP_VERSION')?.trim() ||
    env.get('SOURCE_COMMIT')?.trim() ||
    env.get('GIT_SHA')?.trim() ||
    '0.0.0',
  environment: env.get('APP_ENV') ?? env.get('NODE_ENV'),
  samplingRatio: env.get('OTEL_SAMPLING_RATIO') ?? 1.0,
  userContext: {
    resolver: (ctx) => {
      const user = ctx.auth?.user
      if (!user) {
        return null
      }

      return { id: String(user.id) }
    },
  },
  ...(hasPostHog && !hasCustomOtlp
    ? {
        destinations: {
          posthog: destinations.otlp({
            signals: metricsEnabled ? ['traces', 'logs', 'metrics'] : ['traces', 'logs'],
            headers: {
              Authorization: `Bearer ${posthogToken}`,
            },
            endpoints: {
              traces: `${posthogHost}/i/v1/traces`,
              logs: `${posthogHost}/i/v1/logs`,
              ...(metricsEnabled ? { metrics: `${posthogHost}/i/v1/metrics` } : {}),
            },
          }),
        },
      }
    : {}),
  instrumentations: {
    '@opentelemetry/instrumentation-http': {
      startIncomingSpanHook: () => privateUrlAttributes,
      startOutgoingSpanHook: () => privateUrlAttributes,
      ignoredUrls: ['/ingest/*'],
      mergeIgnoredUrls: true,
    },
    '@opentelemetry/instrumentation-undici': {
      startSpanHook: () => privateUrlAttributes,
      ignoreRequestHook: (request) => ignoredPosthogOrigins.has(request.origin),
    },
    '@opentelemetry/instrumentation-pino': {
      logHook: (_span, record) => {
        const ctx = HttpContext.get()
        if (!ctx) {
          return
        }

        const distinctId = ctx.auth?.user
          ? String(ctx.auth.user.id)
          : ctx.request.header('x-posthog-distinct-id')?.trim()
        if (distinctId) {
          record.posthogDistinctId = distinctId
        }

        const sessionId = ctx.request.header('x-posthog-session-id')?.trim()
        if (sessionId) {
          record.sessionId = sessionId
        }
      },
    },
  },
})
