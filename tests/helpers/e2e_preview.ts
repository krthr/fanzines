import type { WebRoute } from '@e2e-dev/web'

export async function verifyPreview(origin: string, sha: string) {
  const options = {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    cache: 'no-store',
  } as const
  const health = await fetch(origin + '/health', options)
  if (health.status !== 200) throw new Error('Preview unhealthy')
  const revision = await fetch(origin + '/preview-revision.txt?sha=' + sha, options)
  if (!revision.ok || !/^[a-f0-9]{40}$/.test(sha) || (await revision.text()) !== sha)
    throw new Error('Preview revision mismatch')
}

export function guestRequest(origin: string, path: string, request: WebRoute['request']) {
  const url = new URL(request.url)
  return (
    request.method === 'GET' &&
    url.origin === origin &&
    !url.username &&
    !url.password &&
    !url.search &&
    (url.pathname === path ||
      /^\/assets\/[\w./-]+\.(js|css|woff2|png|svg|webp)$/.test(url.pathname))
  )
}

export async function previewRoute(
  route: Pick<WebRoute, 'request' | 'fulfill' | 'abort'>,
  origin: string,
  path: string
) {
  if (!guestRequest(origin, path, route.request)) return route.abort()
  // Never continue a redirect, forward browser cookies, or install a worker.
  const response = await fetch(route.request.url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) return route.abort()
  await route.fulfill({
    body: Buffer.from(await response.arrayBuffer()),
    contentType: response.headers.get('content-type') ?? 'application/octet-stream',
    headers: {
      'content-security-policy':
        "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; worker-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'",
    },
  })
}
