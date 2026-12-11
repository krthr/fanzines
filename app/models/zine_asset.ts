import { DateTime } from 'luxon'
import { belongsTo, manyToMany, scope } from '@adonisjs/lucid/orm'
import type { BelongsTo, ManyToMany } from '@adonisjs/lucid/types/relations'
import { ZineAssetSchema } from '#database/schema'
import User from '#models/user'
import Zine from '#models/zine'
import ZinePublication from '#models/zine_publication'

export default class ZineAsset extends ZineAssetSchema {
  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  @manyToMany(() => Zine, {
    pivotTable: 'zine_draft_assets',
    pivotForeignKey: 'zine_asset_id',
    pivotRelatedForeignKey: 'zine_id',
  })
  declare zines: ManyToMany<typeof Zine>

  @manyToMany(() => ZinePublication, {
    pivotTable: 'zine_publication_assets',
    pivotForeignKey: 'zine_asset_id',
    pivotRelatedForeignKey: 'zine_publication_id',
  })
  declare publications: ManyToMany<typeof ZinePublication>

  static forUser = scope((query, userId: number) => {
    query.where('userId', userId)
  })

  static orphanedBefore = scope((query, cutoff: DateTime) => {
    query
      .where('createdAt', '<', cutoff.toSQL()!)
      .whereNotExists((subquery) => {
        subquery
          .from('zine_draft_assets')
          .whereColumn('zine_draft_assets.zine_asset_id', 'zine_assets.id')
      })
      .whereNotExists((subquery) => {
        subquery
          .from('zine_publication_assets')
          .whereColumn('zine_publication_assets.zine_asset_id', 'zine_assets.id')
      })
  })

  static async totalBytesForUser(userId: number): Promise<number> {
    const row = await ZineAsset.query().where('userId', userId).sum('bytes as total').first()
    return Number(row?.$extras.total ?? 0)
  }
}
