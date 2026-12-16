import { parse } from 'node:path/posix'
import type { HttpContext } from '@adonisjs/core/http'
import logger from '@adonisjs/core/services/logger'
import { urlFor } from '@adonisjs/core/services/url_builder'
import drive from '@adonisjs/drive/services/main'
import type ImagePayload from '#fanzine/image_payload'
import env from '#start/env'

export default class ZineImage {
  static get usesR2() {
    return env.get('DRIVE_DISK') === 'r2'
  }

  constructor(
    readonly key: string,
    private readonly mimeType?: string
  ) {}

  cacheToken() {
    return parse(this.key).name
  }

  publishedCoverUrl(publicId: string) {
    return urlFor('published_zine_covers.show', { publicId }, { qs: { v: this.cacheToken() } })
  }

  socialCardUrl(publicId: string, baseUrl: string) {
    return urlFor(
      'published_zine_og_images',
      { publicId },
      { prefixUrl: baseUrl, qs: { v: this.cacheToken() } }
    )
  }

  contentType() {
    if (this.mimeType) return this.mimeType
    if (this.key.endsWith('.webp')) return 'image/webp'
    if (this.key.endsWith('.jpg')) return 'image/jpeg'
    return 'image/png'
  }

  async store(payload: ImagePayload) {
    await drive.use().put(this.key, payload.bytes(), {
      contentType: payload.mimeType(),
      visibility: 'private',
    })
    return this
  }

  async deleteQuietly(logMessage: string) {
    try {
      await drive.use().delete(this.key)
    } catch (error) {
      logger.error({ err: error, key: this.key }, logMessage)
    }
  }

  async signedUrl(
    options = { expiresIn: '15 mins', ResponseCacheControl: 'private, max-age=300' }
  ) {
    if (!ZineImage.usesR2) return null

    return drive.use('r2').getSignedUrl(this.key, {
      ...options,
      contentType: this.contentType(),
    })
  }

  async serve(response: HttpContext['response'], localCacheControl: string) {
    // A redirect is followed immediately, even for an old share link.
    const signed = await this.signedUrl({
      expiresIn: '1 min',
      ResponseCacheControl: 'private, no-store',
    })
    if (signed) {
      response.header('Cache-Control', 'private, no-store')
      // flow-allow response.md: image clients and crawlers need a plain HTTP redirect with the exact signed query.
      return response.status(302).location(signed)
    }

    const disk = drive.use('fs')
    if (!(await disk.exists(this.key))) return response.status(404)

    response.header('Content-Type', this.contentType())
    response.header('Cache-Control', localCacheControl)
    return response.stream(await disk.getStream(this.key))
  }
}
