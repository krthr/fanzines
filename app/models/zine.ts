import { DateTime } from 'luxon'
import { belongsTo, column, hasOne, scope } from '@adonisjs/lucid/orm'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'
import type { BelongsTo, HasOne } from '@adonisjs/lucid/types/relations'
import { ZineSchema } from '#database/schema'
import ZineConflictException from '#exceptions/zine_conflict_exception'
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

  static publicationStatus = scope<
    typeof Zine,
    (
      query: ModelQueryBuilderContract<typeof Zine>,
      status: 'draft' | 'active' | 'unpublished' | 'taken_down'
    ) => void
  >((query, status) => {
    if (status === 'draft') {
      query.doesntHave('publication')
      return
    }

    const statuses = {
      active: ZinePublicationStatus.ACTIVE,
      unpublished: ZinePublicationStatus.UNPUBLISHED,
      taken_down: ZinePublicationStatus.TAKEN_DOWN,
    }
    query.whereHas('publication', (publication) => publication.where('status', statuses[status]))
  })

  static async countForUser(userId: number, client?: TransactionClientContract): Promise<number> {
    const query = client ? Zine.query({ client }) : Zine.query()
    const row = await query.where('userId', userId).count('* as total').first()
    return Number(row?.$extras.total ?? 0)
  }

  // A copy or publication must not restore images released while its cover was uploading.
  async assertCurrent(client: TransactionClientContract) {
    const latest = await Zine.query({ client })
      .select('version', 'updatedAt')
      .where('userId', this.userId)
      .where('id', this.id)
      .firstOrFail()
    if (latest.version !== this.version) {
      throw new ZineConflictException(latest.version, latest.updatedAt.toISO()!)
    }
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
