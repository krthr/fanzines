import { DateTime } from 'luxon'
import { belongsTo, scope } from '@adonisjs/lucid/orm'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { ZineAssetSchema } from '#database/schema'
import User from '#models/user'

export default class ZineAsset extends ZineAssetSchema {
  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  static forUser = scope((query, userId: number) => {
    query.where('userId', userId)
  })

  static orphanedBefore = scope((query, cutoff: DateTime) => {
    query
      .where('createdAt', '<', cutoff.toSQL()!)
      .whereRaw(
        `NOT EXISTS (
          SELECT 1
          FROM zines, json_each(zines.document, '$.assets') AS draft_asset
          WHERE zines.user_id = zine_assets.user_id
            AND draft_asset.key = zine_assets.sha256
        )`
      )
      .whereRaw(
        `NOT EXISTS (
          SELECT 1
          FROM zine_publications, json_each(zine_publications.document, '$.assets') AS pub_asset
          WHERE zine_publications.user_id = zine_assets.user_id
            AND pub_asset.key = zine_assets.sha256
        )`
      )
  })

  static async totalBytesForUser(
    userId: number,
    client?: TransactionClientContract
  ): Promise<number> {
    const query = client ? ZineAsset.query({ client }) : ZineAsset.query()
    const row = await query.where('userId', userId).sum('bytes as total').first()
    return Number(row?.$extras.total ?? 0)
  }
}
