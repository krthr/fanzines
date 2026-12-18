import { once } from 'node:events'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import { createServer } from 'node:http'
import type { Disk } from '@adonisjs/drive'
import drive from '@adonisjs/drive/services/main'
import { library } from '#tests/helpers/image_quota'
import { getActiveTest } from '@japa/runner'
import env from '#start/env'
import { TINY_PNG_BYTES } from '#tests/helpers/zine_fixtures'

// Drive's default disk stays on the test filesystem. Enable only the offline R2 signer.
export function useR2ImageSigning() {
  const previous = env.get('DRIVE_DISK')
  getActiveTest()!.cleanup(() => env.set('DRIVE_DISK', previous))
  env.set('DRIVE_DISK', 'r2')
}

export async function setupImageDraft(disk: ReturnType<typeof drive.fake>) {
  const owner = await library()
  const { id, hash, bytes } = await owner.createImageDraft()
  const image = await owner.user.related('zineAssets').query().where('sha256', hash).firstOrFail()
  disk.assertExists(image.storageKey)
  return { owner, id, hash, bytes, storageKey: image.storageKey }
}

// flow-allow flow-design-tests: migration fixtures must supply owned files before the new uploader is enabled.
export async function setupOwnedImage(owner: Awaited<ReturnType<typeof library>>) {
  const { id, hash, bytes } = await owner.createImageDraft()
  const storageKey = `zine-assets/${owner.user.id}/owned-${id}.png`
  await drive.use().put(storageKey, TINY_PNG_BYTES)
  await db.table('zine_asset_files').insert({
    user_id: owner.user.id,
    zine_id: id,
    sha256: hash,
    storage_key: storageKey,
    created_at: DateTime.now().toSQL(),
  })
  await owner.user
    .related('zines')
    .query()
    .where('id', id)
    .update({ ownedImagesAt: DateTime.now().toSQL() })
  return { id, hash, bytes, storageKey }
}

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
