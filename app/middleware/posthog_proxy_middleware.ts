import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import posthogConfig from '#config/posthog'

const ALLOWED_METHODS = new Set(['GET', 'POST', 'HEAD'])
const ALLOW_HEADER_VALUE = 'GET, POST, HEAD, OPTIONS'
const MAX_BODY_BYTES = 2 * 1024 * 1024
const UPSTREAM_TIMEOUT_MS = 10_000
const POSTHOG_AUTH_PATTERN = /^Bearer\s+(?:phc_|phs_|phx_)/i
const ABORTED_REQUEST_ERROR_CODES = new Set([
  'ECONNRESET',
  'ECONNABORTED',
  'ERR_STREAM_PREMATURE_CLOSE',
  'EPIPE',
])

const FORWARDED_REQUEST_HEADERS = new Set([
  'content-type',
  'content-encoding',
  'accept',
  'accept-encoding',
  'user-agent',
])

const FORWARDED_RESPONSE_HEADERS = new Set([
  'content-type',
  'cache-control',
  'retry-after',
  'vary',
  'etag',
  'last-modified',
  'expires',
])

export default class PosthogProxyMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const pathname = ctx.request.url(false)
    const prefix = posthogConfig.proxyPath

    if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) {
      return next()
    }

    if (!posthogConfig.projectToken || !posthogConfig.host) {
      return next()
    }

    const method = ctx.request.method().toUpperCase()
    if (method === 'OPTIONS') {
      ctx.response.header('Allow', ALLOW_HEADER_VALUE)
      // flow-allow response.md: PostHog reverse proxy returns raw HTTP status responses instead of Inertia pages or redirects
      return ctx.response.status(204).send('')
    }

    if (!ALLOWED_METHODS.has(method)) {
      ctx.response.header('Allow', ALLOW_HEADER_VALUE)
      // flow-allow response.md: PostHog reverse proxy returns raw HTTP status responses instead of Inertia pages or redirects
      return ctx.response.status(405).send('Method Not Allowed')
    }

    const rawUrl = ctx.request.request.url ?? pathname
    const queryIndex = rawUrl.indexOf('?')
    const search = queryIndex === -1 ? '' : rawUrl.slice(queryIndex)
    const strippedPath = pathname.slice(prefix.length)
    const upstreamPath = strippedPath.length > 0 ? strippedPath : '/'

    const isAssetPath = upstreamPath.startsWith('/static/') || upstreamPath.startsWith('/array/')
    const upstreamBase = (
      isAssetPath ? posthogConfig.assetsHost || posthogConfig.host : posthogConfig.host
    ).replace(/\/+$/, '')

    let targetUrl: URL
    try {
      targetUrl = new URL(`${upstreamBase}${upstreamPath}${search}`)
    } catch (err) {
      ctx.logger.warn({ err }, 'PostHog proxy request failed')
      // flow-allow response.md: PostHog reverse proxy returns raw HTTP status responses instead of Inertia pages or redirects
      return ctx.response.status(502).send('Bad Gateway')
    }

    const headers = this.#buildUpstreamHeaders(ctx, targetUrl)

    let body: Buffer<ArrayBuffer> | undefined
    if (method !== 'GET' && method !== 'HEAD') {
      const readResult = await this.#readRawBody(ctx)
      if (readResult === 'too_large') {
        // flow-allow response.md: PostHog reverse proxy returns raw HTTP status responses instead of Inertia pages or redirects
        return ctx.response.status(413).send('Payload Too Large')
      }
      if (readResult === 'aborted') {
        // flow-allow response.md: PostHog reverse proxy returns raw HTTP status responses instead of Inertia pages or redirects
        return ctx.response.status(499).send('')
      }
      body = readResult
    }

    let upstream: Response
    let responseBody: Buffer<ArrayBuffer>
    try {
      upstream = await fetch(targetUrl.toString(), {
        method,
        headers,
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      })
      responseBody = Buffer.from(await upstream.arrayBuffer())
    } catch (err) {
      ctx.logger.warn({ err }, 'PostHog proxy request failed')
      // flow-allow response.md: PostHog reverse proxy returns raw HTTP status responses instead of Inertia pages or redirects
      return ctx.response.status(502).send('Bad Gateway')
    }

    for (const [name, value] of upstream.headers.entries()) {
      const lowerName = name.toLowerCase()
      if (FORWARDED_RESPONSE_HEADERS.has(lowerName)) {
        ctx.response.header(name, value)
      }
    }

    // flow-allow response.md: PostHog reverse proxy forwards raw upstream binary/text responses instead of Inertia pages or redirects
    return ctx.response.status(upstream.status).send(responseBody)
  }

  #buildUpstreamHeaders(ctx: HttpContext, targetUrl: URL): Headers {
    const headers = new Headers()
    headers.set('host', targetUrl.host)

    const clientIp = ctx.request.ip()
    if (clientIp) {
      headers.set('x-forwarded-for', clientIp)
      headers.set('x-real-ip', clientIp)
    }

    for (const [name, value] of Object.entries(ctx.request.headers())) {
      if (value === undefined) {
        continue
      }

      const normalizedValue = Array.isArray(value) ? value.join(', ') : value
      if (!normalizedValue) {
        continue
      }

      const lowerName = name.toLowerCase()
      if (lowerName === 'authorization') {
        if (POSTHOG_AUTH_PATTERN.test(normalizedValue)) {
          headers.set('authorization', normalizedValue)
        }
        continue
      }

      if (FORWARDED_REQUEST_HEADERS.has(lowerName) || lowerName.startsWith('posthog-')) {
        headers.set(lowerName, normalizedValue)
      }
    }

    return headers
  }

  async #readRawBody(
    ctx: HttpContext
  ): Promise<Buffer<ArrayBuffer> | undefined | 'too_large' | 'aborted'> {
    const contentLengthHeader = ctx.request.header('content-length')
    const declaredLength = contentLengthHeader ? Number(contentLengthHeader) : Number.NaN
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
      return 'too_large'
    }

    if (this.#isStreamAborted(ctx)) {
      return 'aborted'
    }

    const chunks: Buffer[] = []
    let totalBytes = 0

    try {
      for await (const chunk of ctx.request.request) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        totalBytes += buffer.byteLength
        if (totalBytes > MAX_BODY_BYTES) {
          return 'too_large'
        }
        chunks.push(buffer)
      }
    } catch (err) {
      if (this.#isAbortedRequestError(err, ctx)) {
        return 'aborted'
      }
      throw err
    }

    if (this.#isStreamAborted(ctx)) {
      return 'aborted'
    }

    if (chunks.length === 0) {
      return undefined
    }

    return Buffer.concat(chunks, totalBytes)
  }

  #isStreamAborted(ctx: HttpContext): boolean {
    const incoming = ctx.request.request
    return (
      incoming.readableAborted ||
      (incoming.destroyed && !incoming.complete && !incoming.readableEnded) ||
      ctx.response.response.destroyed
    )
  }

  #isAbortedRequestError(err: unknown, ctx: HttpContext): boolean {
    if (this.#isStreamAborted(ctx)) {
      return true
    }

    if (!err || typeof err !== 'object') {
      return false
    }

    const { code, message, name } = err as {
      code?: unknown
      message?: unknown
      name?: unknown
    }
    if (typeof code === 'string' && ABORTED_REQUEST_ERROR_CODES.has(code)) {
      return true
    }

    return message === 'aborted' || name === 'AbortError'
  }
}
