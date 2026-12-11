import { DateTime } from 'luxon'
import string from '@adonisjs/core/helpers/string'
import logger from '@adonisjs/core/services/logger'
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'
import type ImagePayload from '#fanzine/image_payload'
import ZineTakenDownException from '#exceptions/zine_taken_down_exception'
import type Zine from '#models/zine'
import ZinePublication from '#models/zine_publication'
import { ZinePublicationStatus } from '#values/zine_publication_status'
import { type ZineVisibility } from '#values/zine_visibility'

export default class ZinePublishingService {
  async publish(
    zine: Zine,
    input: {
      title: string
      description: string | null
      authorName: string | null
      visibility: ZineVisibility
      allowDownloadFanzine: boolean
      cover?: ImagePayload
      ogImage?: ImagePayload
    }
  ): Promise<ZinePublication> {
    const existing = await zine.related('publication').query().first()
    if (existing?.isTakenDown()) {
      throw new ZineTakenDownException()
    }

    const publicId = existing?.publicId ?? string.random(22)
    const disk = drive.use()

    const oldCoverKey = existing?.coverKey ?? null
    const oldOgImageKey = existing?.ogImageKey ?? null

    let nextCoverKey = oldCoverKey
    let nextOgImageKey = oldOgImageKey
    const uploadedKeys: string[] = []

    try {
      if (input.cover) {
        nextCoverKey = `zine-published/${publicId}/cover-v${zine.version}-${string.random(6)}.${input.cover.extension()}`
        await disk.put(nextCoverKey, input.cover.bytes(), {
          contentType: input.cover.mimeType(),
          visibility: 'private',
        })
        uploadedKeys.push(nextCoverKey)
      }

      if (input.ogImage) {
        nextOgImageKey = `zine-published/${publicId}/og-v${zine.version}-${string.random(6)}.${input.ogImage.extension()}`
        await disk.put(nextOgImageKey, input.ogImage.bytes(), {
          contentType: input.ogImage.mimeType(),
          visibility: 'private',
        })
        uploadedKeys.push(nextOgImageKey)
      }
    } catch (error) {
      await this.#deleteKeysQuietly(uploadedKeys)
      throw error
    }

    return db.transaction(async (trx) => {
      trx.after('rollback', async () => {
        await this.#deleteKeysQuietly(uploadedKeys)
      })

      const draftAssets = await zine.related('assets').query().useTransaction(trx).select('id')
      const assetIds = draftAssets.map((asset) => asset.id)

      const now = DateTime.now()
      let publication: ZinePublication

      if (existing) {
        existing.useTransaction(trx)
        existing.merge({
          status: ZinePublicationStatus.ACTIVE,
          visibility: input.visibility,
          publishedVersion: zine.version,
          title: input.title,
          description: input.description,
          authorName: input.authorName,
          locale: zine.locale,
          allowDownloadFanzine: input.allowDownloadFanzine,
          document: zine.document,
          coverKey: nextCoverKey,
          ogImageKey: nextOgImageKey,
          publishedAt: now,
        })
        await existing.save()
        publication = existing
      } else {
        publication = await ZinePublication.create(
          {
            zineId: zine.id,
            userId: zine.userId,
            publicId,
            status: ZinePublicationStatus.ACTIVE,
            visibility: input.visibility,
            publishedVersion: zine.version,
            title: input.title,
            description: input.description,
            authorName: input.authorName,
            locale: zine.locale,
            allowDownloadFanzine: input.allowDownloadFanzine,
            document: zine.document,
            coverKey: nextCoverKey,
            ogImageKey: nextOgImageKey,
            publishedAt: now,
          },
          { client: trx }
        )
      }

      await publication.related('assets').sync(assetIds)

      const staleKeys: string[] = []
      if (oldCoverKey && oldCoverKey !== nextCoverKey) {
        staleKeys.push(oldCoverKey)
      }
      if (oldOgImageKey && oldOgImageKey !== nextOgImageKey) {
        staleKeys.push(oldOgImageKey)
      }

      if (staleKeys.length > 0) {
        trx.after('commit', async () => {
          await this.#deleteKeysQuietly(staleKeys)
        })
      }

      return publication
    })
  }

  async #deleteKeysQuietly(keys: string[]) {
    const disk = drive.use()
    for (const key of keys) {
      try {
        await disk.delete(key)
      } catch (error) {
        logger.error({ err: error, key }, 'failed to clean up zine publication drive object')
      }
    }
  }
}
