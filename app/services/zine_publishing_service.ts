import { DateTime } from 'luxon'
import string from '@adonisjs/core/helpers/string'
import logger from '@adonisjs/core/services/logger'
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'
import type ImagePayload from '#fanzine/image_payload'
import ZineTakenDownException from '#exceptions/zine_taken_down_exception'
import type Zine from '#models/zine'
import ZineAsset from '#models/zine_asset'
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

    let uploadedCoverKey: string | null = null
    let uploadedOgImageKey: string | null = null
    const uploadedKeys: string[] = []

    try {
      if (input.cover) {
        uploadedCoverKey = `zine-published/${publicId}/cover-v${zine.version}-${string.random(6)}.${input.cover.extension()}`
        await disk.put(uploadedCoverKey, input.cover.bytes(), {
          contentType: input.cover.mimeType(),
          visibility: 'private',
        })
        uploadedKeys.push(uploadedCoverKey)
      }

      if (input.ogImage) {
        uploadedOgImageKey = `zine-published/${publicId}/og-v${zine.version}-${string.random(6)}.${input.ogImage.extension()}`
        await disk.put(uploadedOgImageKey, input.ogImage.bytes(), {
          contentType: input.ogImage.mimeType(),
          visibility: 'private',
        })
        uploadedKeys.push(uploadedOgImageKey)
      }
    } catch (error) {
      await this.#deleteKeysQuietly(uploadedKeys)
      throw error
    }

    let rollbackHandled = false

    try {
      return await db.transaction(async (trx) => {
        if (uploadedKeys.length > 0) {
          trx.after('rollback', async () => {
            rollbackHandled = true
            await this.#deleteKeysQuietly(uploadedKeys)
          })
        }

        await zine.assertCurrent(trx)
        const current = await ZinePublication.query({ client: trx })
          .where('userId', zine.userId)
          .where('zineId', zine.id)
          .first()
        if (current?.isTakenDown()) {
          throw new ZineTakenDownException()
        }

        const previousCoverKey = current?.coverKey ?? null
        const previousOgImageKey = current?.ogImageKey ?? null
        const nextCoverKey = uploadedCoverKey ?? previousCoverKey
        const nextOgImageKey = uploadedOgImageKey ?? previousOgImageKey

        const now = DateTime.now()
        let publication: ZinePublication

        if (current) {
          const updatedRows = await trx
            .from('zine_publications')
            .where('id', current.id)
            .whereNot('status', ZinePublicationStatus.TAKEN_DOWN)
            .update({
              status: ZinePublicationStatus.ACTIVE,
              visibility: input.visibility,
              published_version: zine.version,
              title: input.title,
              description: input.description,
              author_name: input.authorName,
              locale: zine.locale,
              allow_download_fanzine: input.allowDownloadFanzine,
              document: JSON.stringify(zine.document),
              cover_key: nextCoverKey,
              og_image_key: nextOgImageKey,
              published_at: now.toSQL(),
              updated_at: now.toSQL(),
            })

          const affectedCount = Array.isArray(updatedRows)
            ? Number(updatedRows[0] ?? 0)
            : Number(updatedRows)
          if (affectedCount === 0) {
            throw new ZineTakenDownException()
          }

          const removed = Object.keys(current.document.assets).filter(
            (hash) => !zine.referencesAsset(hash)
          )
          await ZineAsset.releaseUnused(zine.userId, removed, trx)

          publication = await ZinePublication.query({ client: trx })
            .where('id', current.id)
            .firstOrFail()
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

        const staleKeys: string[] = []
        if (previousCoverKey && previousCoverKey !== nextCoverKey) {
          staleKeys.push(previousCoverKey)
        }
        if (previousOgImageKey && previousOgImageKey !== nextOgImageKey) {
          staleKeys.push(previousOgImageKey)
        }

        if (staleKeys.length > 0) {
          trx.after('commit', async () => {
            await this.#deleteKeysQuietly(staleKeys)
          })
        }

        return publication
      })
    } catch (error) {
      if (!rollbackHandled && uploadedKeys.length > 0) {
        await this.#deleteKeysQuietly(uploadedKeys)
      }
      throw error
    }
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
