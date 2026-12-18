import { belongsTo, column } from '@adonisjs/lucid/orm'
import { DateTime } from 'luxon'
import PublicationConflictException from '#exceptions/publication_conflict_exception'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { ZinePublicationSchema } from '#database/schema'
import FanzineDocument from '#fanzine/fanzine_document'
import User from '#models/user'
import Zine from '#models/zine'
import { ZinePublicationStatus } from '#values/zine_publication_status'
import { ZineVisibility } from '#values/zine_visibility'
import type { ZineDocumentV1 } from '../../types/fanzine.js'

export default class ZinePublication extends ZinePublicationSchema {
  @column(FanzineDocument.columnCodec)
  declare document: ZineDocumentV1

  @column({
    consume: (value: unknown): boolean => Boolean(value),
  })
  declare allowDownloadFanzine: boolean

  @belongsTo(() => Zine)
  declare zine: BelongsTo<typeof Zine>

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  isPubliclyReadable(): boolean {
    return this.status === ZinePublicationStatus.ACTIVE
  }

  async unpublish(this: ZinePublication, expectedRevision: number) {
    if (this.revision !== expectedRevision) throw new PublicationConflictException()
    if (!this.isPubliclyReadable()) return false

    const changes = {
      status: ZinePublicationStatus.UNPUBLISHED,
      revision: expectedRevision + 1,
      updatedAt: DateTime.now(),
    }
    const [affected] = await ZinePublication.query()
      .where('userId', this.userId)
      .where('zineId', this.zineId)
      .where('id', this.id)
      .where('revision', expectedRevision)
      .where('status', ZinePublicationStatus.ACTIVE)
      .update({ ...changes, updatedAt: changes.updatedAt.toSQL() })
    if (!affected) throw new PublicationConflictException()

    this.merge(changes)
    return true
  }

  isTakenDown(): boolean {
    return this.status === ZinePublicationStatus.TAKEN_DOWN
  }

  isIndexable(): boolean {
    return this.isPubliclyReadable() && this.visibility === ZineVisibility.PUBLIC
  }

  referencesAsset(sha256: string): boolean {
    return Object.hasOwn(this.document?.assets ?? {}, sha256)
  }
}
