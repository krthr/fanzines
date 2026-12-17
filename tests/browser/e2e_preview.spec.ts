import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from '@japa/runner'
import { previewRoute } from '../helpers/e2e_preview.ts'

test('guest editor loads assets without exchanging cookies or following redirects', async ({
  assert,
  browserContext,
}) => {
  // A separate HTTP origin stands in for Coolify, including a redirect outside the allowlist.
  const requests: string[] = []
  await using server = createServer((request, response) => {
    requests.push(request.url!)
    if (request.headers.cookie) return response.writeHead(403).end()
    response.setHeader('Set-Cookie', 'preview=private; Path=/')
    if (request.url === '/assets/redirect.js')
      return response.writeHead(302, { Location: '/login' }).end()
    if (request.url === '/assets/editor.js')
      return response
        .writeHead(200, { 'Content-Type': 'text/javascript' })
        .end('document.title="Ready"')
    return response
      .writeHead(200, { 'Content-Type': 'text/html' })
      .end('<script src="/assets/editor.js"></script><script src="/assets/redirect.js"></script>')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing fixture port')
  const origin = 'http://127.0.0.1:' + address.port
  await browserContext.addCookies([{ name: 'browser', value: 'private', url: origin }])
  await browserContext.route('**/*', async (route) => {
    const request = route.request()
    await previewRoute(
      {
        request: {
          url: request.url(),
          method: request.method(),
          headers: await request.allHeaders(),
        },
        abort: () => route.abort(),
        fulfill: ({ headers, contentType, body }) =>
          route.fulfill({ headers, contentType, body: Buffer.from(body!) }),
      },
      origin,
      '/en/editor'
    )
  })
  const page = await browserContext.newPage()
  // flow-allow testing.md: the independent preview origin has no named application route.
  await page.goto(origin + '/en/editor')
  await page.assertTitle('Ready')
  assert.sameMembers(requests, ['/en/editor', '/assets/editor.js', '/assets/redirect.js'])
  const cookies = await browserContext.cookies(origin)
  assert.deepEqual(
    cookies.map(({ name }) => name),
    ['browser']
  )
})
