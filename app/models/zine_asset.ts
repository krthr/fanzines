import { DateTime } from 'luxon'
import { belongsTo, scope } from '@adonisjs/lucid/orm'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { ZineAssetSchema } from '#database/schema'
import User from '#models/user'

const MATERIALIZED_REFERENCED_ASSETS_CTE = `
  WITH referenced AS MATERIALIZED (
    SELECT zines.user_id, draft_asset.key AS sha256
    FROM zines, json_each(zines.document, '$.assets') AS draft_asset
    UNION
    SELECT zine_publications.user_id, pub_asset.key AS sha256
    FROM zine_publications, json_each(zine_publications.document, '$.assets') AS pub_asset
  )
`

export default class ZineAsset extends ZineAssetSchema {
  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  static forUser = scope((query, userId: number) => {
    query.where('userId', userId)
  })

  static async summarizeOrphansBefore(
    cutoff: DateTime
  ): Promise<{ count: number; totalBytes: number }> {
    const result = await db.rawQuery(
      `${MATERIALIZED_REFERENCED_ASSETS_CTE}
      SELECT COUNT(*) AS total_count, COALESCE(SUM(zine_assets.bytes), 0) AS total_bytes
      FROM zine_assets
      LEFT JOIN referenced
        ON referenced.user_id = zine_assets.user_id
       AND referenced.sha256 = zine_assets.sha256
      WHERE zine_assets.created_at < ?
        AND referenced.sha256 IS NULL`,
      [cutoff.toSQL()!]
    )

    const rows = (Array.isArray(result) ? result : (result.rows ?? [])) as Array<{
      total_count: number | string
      total_bytes: number | string
    }>
    const first = rows[0]
    return {
      count: Number(first?.total_count ?? 0),
      totalBytes: Number(first?.total_bytes ?? 0),
    }
  }

  static async listOrphansBeforeBatch(
    cutoff: DateTime,
    afterId: number,
    limit: number
  ): Promise<Array<{ id: number; storageKey: string; bytes: number }>> {
    const result = await db.rawQuery(
      `${MATERIALIZED_REFERENCED_ASSETS_CTE}
      SELECT zine_assets.id, zine_assets.storage_key, zine_assets.bytes
      FROM zine_assets
      LEFT JOIN referenced
        ON referenced.user_id = zine_assets.user_id
       AND referenced.sha256 = zine_assets.sha256
      WHERE zine_assets.created_at < ?
        AND zine_assets.id > ?
        AND referenced.sha256 IS NULL
      ORDER BY zine_assets.id ASC
      LIMIT ?`,
      [cutoff.toSQL()!, afterId, limit]
    )

    const rows = (Array.isArray(result) ? result : (result.rows ?? [])) as Array<{
      id: number
      storage_key: string
      bytes: number
    }>

    return rows.map((row) => ({
      id: Number(row.id),
      storageKey: row.storage_key,
      bytes: Number(row.bytes),
    }))
  }

  static async deleteIfOrphaned(id: number, cutoff: DateTime): Promise<boolean> {
    const deleted = await ZineAsset.query()
      .where('id', id)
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
      .delete()

    const affectedCount = Array.isArray(deleted) ? Number(deleted[0] ?? 0) : Number(deleted)
    return affectedCount > 0
  }

  static async totalBytesForUser(
    userId: number,
    client?: TransactionClientContract
  ): Promise<number> {
    const query = client ? ZineAsset.query({ client }) : ZineAsset.query()
    const row = await query.where('userId', userId).sum('bytes as total').first()
    return Number(row?.$extras.total ?? 0)
  }
}
