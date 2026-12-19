import { DateTime } from 'luxon'
import string from '@adonisjs/core/helpers/string'
import PublicationConflictException from '#exceptions/publication_conflict_exception'
import type User from '#models/user'
import type ImagePayload from '#fanzine/image_payload'
import ZineImage from '#fanzine/zine_image'
import ZineTakenDownException from '#exceptions/zine_taken_down_exception'
import type Zine from '#models/zine'
import ZineAsset from '#models/zine_asset'
import ZinePublication from '#models/zine_publication'
import { ZinePublicationStatus } from '#values/zine_publication_status'
import { type ZineVisibility } from '#values/zine_visibility'

const CLEANUP_LOG = 'failed to clean up zine publication drive object'

export default class ZinePublishingService {
  async publish(
    user: User,
    zine: Zine,
    input: {
      missingImage: string
      storageQuotaExceeded: string
      expectedRevision: number
      title: string
      description: string | null
      authorName: string | null
      visibility: ZineVisibility
      allowDownloadFanzine: boolean
      cover?: ImagePayload
      ogImage?: ImagePayload
    }
  ): Promise<ZinePublication> {
    const existing = await zine.related('publication').query().where('userId', zine.userId).first()
    if (existing?.isTakenDown()) throw new ZineTakenDownException()
    // Revision zero means the creator reviewed a fanzine with no publication yet.
    if ((existing?.revision ?? 0) !== input.expectedRevision)
      throw new PublicationConflictException()

    const files = await ZineAsset.draftFiles(zine, input.missingImage)
    const draftImages = new Set(files.map(({ sha256 }) => sha256))
    const publicId = existing?.publicId ?? string.random(22)
    const uploaded: ZineImage[] = []
    const upload = async (prefix: 'cover' | 'og', payload?: ImagePayload) => {
      if (!payload) return null
      const image = await ZineImage.forPublished(publicId, prefix, zine.version, payload).store(
        payload
      )
      uploaded.push(image)
      return image.key
    }

    let uploadedCoverKey: string | null
    let uploadedOgImageKey: string | null
    try {
      uploadedCoverKey = await upload('cover', input.cover)
      uploadedOgImageKey = await upload('og', input.ogImage)
    } catch (error) {
      await Promise.all(uploaded.map((image) => image.deleteQuietly(CLEANUP_LOG)))
      throw error
    }

    try {
      return await ZineAsset.writeTransaction(async (trx) => {
        await zine.assertCurrent(trx)
        const current = await ZinePublication.query({ client: trx })
          .where('userId', zine.userId)
          .where('zineId', zine.id)
          .first()
        if (current?.isTakenDown()) throw new ZineTakenDownException()
        if ((current?.revision ?? 0) !== input.expectedRevision)
          throw new PublicationConflictException()

        const before = await ZineAsset.totalBytesForUser(user.id, trx)
        const nextCoverKey = uploadedCoverKey ?? current?.coverKey ?? null
        const nextOgImageKey = uploadedOgImageKey ?? current?.ogImageKey ?? null
        const now = DateTime.now()
        let publication: ZinePublication

        if (current) {
          const updatedRows = await trx
            .from('zine_publications')
            .where('id', current.id)
            .where('user_id', zine.userId)
            .where('zine_id', zine.id)
            .where('revision', input.expectedRevision)
            .whereNot('status', ZinePublicationStatus.TAKEN_DOWN)
            .update({
              status: ZinePublicationStatus.ACTIVE,
              visibility: input.visibility,
              published_version: zine.version,
              revision: current.revision + 1,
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

          const affected = Number(Array.isArray(updatedRows) ? (updatedRows[0] ?? 0) : updatedRows)
          if (affected === 0) throw new PublicationConflictException()

          const removed = Object.keys(current.document.assets).filter(
            (hash) => !draftImages.has(hash)
          )
          const shared = await ZineAsset.startFileGracePeriod(zine, removed, trx)
          await ZineAsset.releaseUnused(zine.userId, shared, trx)
          publication = await ZinePublication.query({ client: trx })
            .where('id', current.id)
            .where('userId', zine.userId)
            .where('zineId', zine.id)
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
              revision: 1,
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

        await ZineAsset.checkSpace(user, before, input.storageQuotaExceeded, trx)
        const staleKeys = [
          current?.coverKey !== nextCoverKey ? current?.coverKey : null,
          current?.ogImageKey !== nextOgImageKey ? current?.ogImageKey : null,
        ].filter((key): key is string => Boolean(key))

        if (staleKeys.length > 0) {
          trx.after('commit', async () => {
            await Promise.all(staleKeys.map((key) => new ZineImage(key).deleteQuietly(CLEANUP_LOG)))
          })
        }

        return publication
      })
    } catch (error) {
      await Promise.all(uploaded.map((image) => image.deleteQuietly(CLEANUP_LOG)))
      throw error
    }
  }
}
