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

  static async loadReferencedKeys(): Promise<Set<string>> {
    const result = await db.rawQuery(
      `SELECT zines.user_id, draft_asset.key AS sha256
      FROM zines, json_each(zines.document, '$.assets') AS draft_asset
      UNION
      SELECT zine_publications.user_id, pub_asset.key AS sha256
      FROM zine_publications, json_each(zine_publications.document, '$.assets') AS pub_asset`
    )

    const rows = (Array.isArray(result) ? result : (result.rows ?? [])) as Array<{
      user_id: number | string
      sha256: string
    }>
    const referenced = new Set<string>()
    for (const row of rows) {
      referenced.add(`${Number(row.user_id)}:${row.sha256}`)
    }
    return referenced
  }

  static async listCreatedBeforeBatch(
    cutoff: DateTime,
    afterId: number,
    limit: number
  ): Promise<
    Array<{ id: number; userId: number; sha256: string; storageKey: string; bytes: number }>
  > {
    const rows = await ZineAsset.query()
      .select('id', 'userId', 'sha256', 'storageKey', 'bytes')
      .where('createdAt', '<', cutoff.toSQL()!)
      .where('id', '>', afterId)
      .orderBy('id', 'asc')
      .limit(limit)

    return rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      sha256: row.sha256,
      storageKey: row.storageKey,
      bytes: row.bytes,
    }))
  }

  static async deleteIfCreatedBefore(id: number, cutoff: DateTime): Promise<boolean> {
    const deleted = await ZineAsset.query()
      .where('id', id)
      .where('createdAt', '<', cutoff.toSQL()!)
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
