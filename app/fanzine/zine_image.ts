import { parse } from 'node:path/posix'
import type { HttpContext } from '@adonisjs/core/http'
import { urlFor } from '@adonisjs/core/services/url_builder'
import drive from '@adonisjs/drive/services/main'
import env from '#start/env'

export default class ZineImage {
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

  async signedUrl() {
    if (env.get('DRIVE_DISK') !== 'r2') return null

    return await drive.use('r2').getSignedUrl(this.key, {
      expiresIn: '15 mins',
      contentType: this.contentType(),
    })
  }

  async serve(response: HttpContext['response'], localCacheControl: string) {
    const signed = await this.signedUrl()
    if (signed) {
      response.header('Cache-Control', 'private, no-store')
      // flow-allow response.md: image clients and crawlers need a plain HTTP redirect with the exact signed query.
      return response.status(302).location(signed)
    }

    const disk = drive.use('fs')
    if (!(await disk.exists(this.key))) return response.status(404)

    const stream = await disk.getStream(this.key)
    response.header('Content-Type', this.contentType())
    response.header('Cache-Control', localCacheControl)
    return response.stream(stream)
  }
}
