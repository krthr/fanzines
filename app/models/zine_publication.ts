import { belongsTo, column } from '@adonisjs/lucid/orm'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type { Infer } from '@vinejs/vine/types'
import type { moderateZineValidator } from '#validators/zine_moderation'
import PublicationConflictException from '#exceptions/publication_conflict_exception'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { ZinePublicationSchema } from '#database/schema'
import FanzineDocument from '#fanzine/fanzine_document'
import ZineImage from '#fanzine/zine_image'
import User from '#models/user'
import Zine from '#models/zine'
import ZineAsset from '#models/zine_asset'
import { ZinePublicationStatus } from '#values/zine_publication_status'
import { ZineVisibility } from '#values/zine_visibility'
import type { ZineDocumentV1 } from '../../types/fanzine.js'

export default class ZinePublication extends ZinePublicationSchema {
  @column(FanzineDocument.columnCodec)
  declare document: ZineDocumentV1 | null

  @column({
    consume: (value: unknown): boolean => Boolean(value),
  })
  declare allowDownloadFanzine: boolean

  @belongsTo(() => Zine)
  declare zine: BelongsTo<typeof Zine>

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  isPubliclyReadable(): boolean {
    return this.status === ZinePublicationStatus.ACTIVE && this.document !== null
  }

  snapshotOnlyImages(zine: Zine) {
    return Object.keys(this.document?.assets ?? {}).filter(
      (hash) => !Object.hasOwn(zine.document.assets, hash)
    )
  }

  async unpublish(this: ZinePublication, expectedRevision: number) {
    if (this.revision !== expectedRevision || !this.isPubliclyReadable()) {
      throw new PublicationConflictException()
    }

    const changes = {
      status: ZinePublicationStatus.UNPUBLISHED,
      revision: expectedRevision + 1,
      document: null,
      coverKey: null,
      ogImageKey: null,
      updatedAt: DateTime.now(),
    }
    const previews = [this.coverKey, this.ogImageKey]
    await ZineAsset.writeTransaction(async (trx) => {
      const [affected] = await ZinePublication.query({ client: trx })
        .where('userId', this.userId)
        .where('zineId', this.zineId)
        .where('id', this.id)
        .where('revision', expectedRevision)
        .where('status', ZinePublicationStatus.ACTIVE)
        .update({ ...changes, updatedAt: changes.updatedAt.toSQL() })
      if (!affected) throw new PublicationConflictException()

      const zine = await Zine.query({ client: trx })
        .where('userId', this.userId)
        .where('id', this.zineId)
        .firstOrFail()
      const removed = this.snapshotOnlyImages(zine)
      await ZineAsset.startFileGracePeriod(zine, removed, trx)
      await ZineAsset.releaseUnused(this.userId, removed, trx)

      trx.after('commit', async () => {
        await Promise.all(
          previews.map(
            (key) =>
              key &&
              new ZineImage(key).deleteQuietly('failed to clean up zine publication drive object')
          )
        )
      })
    })

    this.merge(changes)
  }

  async moderate(moderator: User, payload: Infer<typeof moderateZineValidator>) {
    const takingDown = payload.action === 'take_down'
    // Invalidate reviews made before a takedown, including after restoration.
    const now = DateTime.now().toSQL()
    await ZinePublication.query()
      .where('id', this.id)
      .where('userId', this.userId)
      .whereNotNull('document')
      .update({
        status: takingDown ? ZinePublicationStatus.TAKEN_DOWN : ZinePublicationStatus.UNPUBLISHED,
        moderatedAt: takingDown ? now : null,
        moderatedByUserId: takingDown ? moderator.id : null,
        moderationReason: takingDown ? (payload.reason ?? null) : null,
        revision: db.raw('revision + 1'),
        updatedAt: now,
      })
  }

  isTakenDown(): boolean {
    return this.status === ZinePublicationStatus.TAKEN_DOWN
  }

  isIndexable(): boolean {
    return this.isPubliclyReadable() && this.visibility === ZineVisibility.PUBLIC
  }

  referencesAsset(sha256: string): boolean {
    return this.document !== null && FanzineDocument.storedAssetIds(this.document).includes(sha256)
  }
}
