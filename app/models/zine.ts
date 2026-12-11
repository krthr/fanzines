import { DateTime } from 'luxon'
import { belongsTo, column, hasOne, scope } from '@adonisjs/lucid/orm'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { BelongsTo, HasOne } from '@adonisjs/lucid/types/relations'
import { ZineSchema } from '#database/schema'
import User from '#models/user'
import ZinePublication from '#models/zine_publication'
import { ZinePublicationStatus } from '#values/zine_publication_status'
import type { ZineDocumentV1 } from '../../types/fanzine.js'

export default class Zine extends ZineSchema {
  @column({
    consume: (value: unknown): ZineDocumentV1 =>
      typeof value === 'string' ? (JSON.parse(value) as ZineDocumentV1) : (value as ZineDocumentV1),
    prepare: (value: unknown): string =>
      typeof value === 'string' ? value : JSON.stringify(value),
  })
  declare document: ZineDocumentV1

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  @hasOne(() => ZinePublication)
  declare publication: HasOne<typeof ZinePublication>

  static forUser = scope((query, userId: number) => {
    query.where('userId', userId)
  })

  static async countForUser(userId: number, client?: TransactionClientContract): Promise<number> {
    const query = client ? Zine.query({ client }) : Zine.query()
    const row = await query.where('userId', userId).count('* as total').first()
    return Number(row?.$extras.total ?? 0)
  }

  isPublished(): boolean {
    return this.publication?.status === ZinePublicationStatus.ACTIVE
  }

  hasUnpublishedChanges(): boolean {
    if (!this.publication || this.publication.status !== ZinePublicationStatus.ACTIVE) {
      return false
    }

    return this.version > this.publication.publishedVersion
  }

  referencesAsset(sha256: string): boolean {
    return Object.hasOwn(this.document?.assets ?? {}, sha256)
  }

  touchUpdatedAt() {
    this.updatedAt = DateTime.now()
  }
}
