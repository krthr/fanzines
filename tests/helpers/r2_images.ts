import { once } from 'node:events'
import { createServer } from 'node:http'
import type { Disk } from '@adonisjs/drive'
import { getActiveTest } from '@japa/runner'
import { useR2ImageSigning } from '#tests/helpers/image_quota'
import { TINY_PNG_BYTES } from '#tests/helpers/zine_fixtures'

// A separate origin exercises browser CORS, including redirects after expiration.
export async function serveTestImage(disk: Disk, key: string, expireFirst = false) {
  useR2ImageSigning()
  const grants = new Map<string, boolean>()
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'private, no-store')
    if (!grants.get(request.url ?? '')) {
      response.writeHead(403).end()
      return
    }
    response.setHeader(
      'Access-Control-Allow-Origin',
      `http://${process.env.HOST}:${process.env.PORT}`
    )
    response.setHeader('Content-Type', 'image/png')
    response.end(TINY_PNG_BYTES)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  getActiveTest()!.cleanup(() => {
    server.close()
    server.closeAllConnections()
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing test bucket address')
  const origin = `http://127.0.0.1:${address.port}`
  disk.getSignedUrl = async (path) => {
    const sequence = grants.size + 1
    const url = `/test-images/${path}?grant=${sequence}`
    grants.set(url, path === key && !(expireFirst && sequence === 1))
    return origin + url
  }
  return {
    origin,
    expire() {
      for (const url of grants.keys()) grants.set(url, false)
    },
  }
}
