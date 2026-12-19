import { DateTime } from 'luxon'
import { belongsTo } from '@adonisjs/lucid/orm'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { ZineAssetSchema } from '#database/schema'
import type { ImagePruningCutoffs } from '../../types/fanzine.js'
import User from '#models/user'
import type Zine from '#models/zine'
import ZinePublication from '#models/zine_publication'
import ZineImage from '#fanzine/zine_image'
import FanzineDocument from '#fanzine/fanzine_document'
import ZineQuotaExceededException from '#exceptions/zine_quota_exceeded_exception'

// UNION counts a draft and any retained snapshot as one project.
const PROJECT_IMAGES = `
  SELECT z.id AS zine_id, image.key AS sha256
  FROM zines z, json_each(z.document, '$.assets') image WHERE z.user_id = ?
  UNION
  SELECT p.zine_id, image.key AS sha256
  FROM zine_publications p, json_each(p.document, '$.assets') image WHERE p.user_id = ?
`

// Maintenance spans all owners. The shared asset still carries the charge and upload
// reservations. Its individual files live only as long as their own fanzine needs them.
const AGED_FILES = `
  SELECT * FROM zine_asset_files WHERE COALESCE(updated_at, created_at) < :cutoff
`

const UNUSED_FILES = `
  SELECT f.id, f.storage_key, a.bytes
  FROM files f
  JOIN zine_assets a ON a.user_id = f.user_id AND a.sha256 = f.sha256
  LEFT JOIN referenced r ON r.user_id = f.user_id AND r.zine_id = f.zine_id AND r.sha256 = f.sha256
  WHERE r.zine_id IS NULL
    AND (a.released_at IS NULL OR a.released_at < :cutoff)
    AND NOT EXISTS (
      SELECT 1 FROM zine_asset_reservations
      WHERE asset_id = a.id AND created_at >= :reservationCutoff
    )
`

// Read each document once per batch, even when hundreds of its files are candidates.
const UNUSED_FILE_BATCH = `
  WITH files AS MATERIALIZED (
    ${AGED_FILES} AND id IN (SELECT value FROM json_each(:ids))
  ), referenced AS MATERIALIZED (
    SELECT z.user_id, z.id AS zine_id, image.key AS sha256
    FROM zines z, json_each(z.document, '$.assets') image
    WHERE z.id IN (SELECT zine_id FROM files)
    UNION ALL
    SELECT p.user_id, p.zine_id, image.key
    FROM zine_publications p, json_each(p.document, '$.assets') image
    WHERE p.zine_id IN (SELECT zine_id FROM files)
  )
  ${UNUSED_FILES}
`

export default class ZineAsset extends ZineAssetSchema {
  static async writeTransaction<T>(
    callback: (trx: TransactionClientContract) => Promise<T>
  ): Promise<T> {
    return db.transaction(async (trx) => {
      // Global zero-row write: acquires SQLite's write lock before reads so WAL
      // read-to-write upgrades honor busy_timeout instead of failing immediately
      // with SQLITE_BUSY, and concurrent quota sums serialize cleanly.
      await trx.rawQuery('DELETE FROM zine_asset_reservations WHERE 1 = 0')
      return callback(trx)
    })
  }
  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>

  // The caller authorizes the draft or snapshot. A missing owned file must never
  // resolve to the account original, even if a sibling has the same image.
  static #filesFor(source: Zine | ZinePublication, client?: TransactionClientContract) {
    const zineId = source instanceof ZinePublication ? source.zineId : source.id
    return ZineAsset.query({ client })
      .join('zines as z', 'z.user_id', 'zine_assets.user_id')
      .leftJoin('zine_asset_files as f', (join) => {
        join
          .on('f.zine_id', 'z.id')
          .on('f.user_id', 'zine_assets.user_id')
          .on('f.sha256', 'zine_assets.sha256')
      })
      .where('z.id', zineId)
      .where('zine_assets.user_id', source.userId)
      .where((scope) => scope.whereNull('z.owned_images_at').orWhereNotNull('f.id'))
      .select('zine_assets.sha256', 'zine_assets.mime_type')
      .select(
        (client ?? db).raw(
          'CASE WHEN z.owned_images_at IS NULL THEN zine_assets.storage_key ELSE f.storage_key END AS storage_key'
        )
      )
  }

  static async referencedFile(source: Zine | ZinePublication, sha256: string) {
    if (!source.referencesAsset(sha256)) return null
    return ZineAsset.#filesFor(source).where('zine_assets.sha256', sha256).first()
  }

  static async signedUrlsFor(source: Zine | ZinePublication) {
    const urls: Record<string, string> = {}
    if (!ZineImage.usesR2 || !source.document) return urls

    const hashes = FanzineDocument.storedAssetIds(source.document)
    if (!hashes.length) return urls

    const assets = await ZineAsset.#filesFor(source).whereIn('zine_assets.sha256', hashes)
    await Promise.all(
      assets.map(async (asset) => {
        const url = await new ZineImage(asset.storageKey, asset.mimeType).signedUrl()
        if (url) urls[asset.sha256] = url
      })
    )
    return urls
  }

  static async storageForUser(userId: number) {
    // One row per project plus a null bucket for charged uploads awaiting a save or cleanup.
    const rows: { zine_id: number | null; exclusive: number; shared: number }[] = await db.rawQuery(
      `WITH projects AS (${PROJECT_IMAGES}),
      usage AS (
        SELECT zine_id, a.bytes, COUNT(zine_id) OVER (PARTITION BY a.id)
          + EXISTS (SELECT 1 FROM zine_asset_reservations r WHERE r.asset_id = a.id) AS projects
        FROM zine_assets a LEFT JOIN projects ON projects.sha256 = a.sha256
        WHERE a.user_id = ? AND a.released_at IS NULL
      )
      SELECT zine_id,
        SUM(CASE WHEN projects <= 1 THEN bytes ELSE 0 END) AS exclusive,
        SUM(CASE WHEN projects > 1 THEN bytes ELSE 0 END) AS shared
      FROM usage GROUP BY zine_id`,
      [userId, userId, userId]
    )
    return rows
  }

  static async startFileGracePeriod(zine: Zine, removed: string[], trx: TransactionClientContract) {
    if (!removed.length) return
    // Restart this file's undo window on every removal. A sibling may keep the
    // account original charged, and pruning rechecks both versions before deletion.
    await trx
      .from('zine_asset_files')
      .where('user_id', zine.userId)
      .where('zine_id', zine.id)
      .whereIn('sha256', removed)
      .update({ updated_at: DateTime.now().toSQL() })
  }

  static #unreserved(userId: number, removed: string[], trx: TransactionClientContract) {
    return ZineAsset.query({ client: trx })
      .where('userId', userId)
      .whereIn('sha256', removed)
      .whereNotExists((query) =>
        query.from('zine_asset_reservations').whereColumn('asset_id', 'zine_assets.id')
      )
  }

  static async reclaimableOnUnpublish(
    zine: Zine,
    removed: string[],
    trx: TransactionClientContract
  ) {
    if (!removed.length) return 0
    // The draft has already been excluded. Only references from other projects can remain.
    const row = await ZineAsset.#unreserved(zine.userId, removed, trx)
      .whereNull('releasedAt')
      .whereRaw(`sha256 NOT IN (SELECT sha256 FROM (${PROJECT_IMAGES}) WHERE zine_id <> ?)`, [
        zine.userId,
        zine.userId,
        zine.id,
      ])
      .sum('bytes as total')
      .first()
    return Number(row?.$extras.total ?? 0)
  }

  static async releaseUnused(userId: number, removed: string[], trx: TransactionClientContract) {
    if (!removed.length) return

    // Only the references just removed can release space. Unrelated pending uploads stay charged.
    await ZineAsset.#unreserved(userId, removed, trx)
      .whereRaw(`sha256 NOT IN (SELECT sha256 FROM (${PROJECT_IMAGES}))`, [userId, userId])
      .update({ releasedAt: DateTime.now().toSQL() })
  }

  static async totalBytesForUser(
    userId: number,
    client?: TransactionClientContract
  ): Promise<number> {
    const row = await ZineAsset.query({ client })
      .where('userId', userId)
      .whereNull('releasedAt')
      .sum('bytes as total')
      .first()
    return Number(row?.$extras.total ?? 0)
  }

  static async checkSpace(
    user: User,
    bytes: number,
    message: string,
    client: TransactionClientContract
  ) {
    const used = await ZineAsset.totalBytesForUser(user.id, client)
    const limits = await user.limits(client)
    if (used + bytes > limits.maxAssetBytes) {
      throw new ZineQuotaExceededException(message, !limits.isPro, 'images')
    }
  }

  // The asset is already owner-scoped. Older clients without a session share one reservation.
  async reserve(client: TransactionClientContract, editor = 'legacy') {
    await client
      .table('zine_asset_reservations')
      .insert({ asset_id: this.id, editor, created_at: this.createdAt.toSQL() })
      .onConflict(['asset_id', 'editor'])
      .merge(['created_at'])
  }

  static async clearReservations(
    userId: number,
    editor: string,
    client?: TransactionClientContract
  ) {
    const query = client
      ? client.from('zine_asset_reservations')
      : db.from('zine_asset_reservations')
    await query
      .where('editor', editor)
      .whereIn('asset_id', (subquery) => {
        subquery.from('zine_assets').select('id').where('user_id', userId)
      })
      .delete()
  }

  static async prepareUpload(
    user: User,
    sha256: string,
    bytes: number,
    message: string,
    client: TransactionClientContract,
    editor?: string
  ) {
    const asset = await ZineAsset.query({ client })
      .where('userId', user.id)
      .where('sha256', sha256)
      .first()
    if (!asset || asset.releasedAt) {
      await ZineAsset.checkSpace(user, asset?.bytes ?? bytes, message, client)
    }
    if (!asset) return null

    asset.releasedAt = null
    asset.createdAt = DateTime.now()
    await asset.save()
    await asset.reserve(client, editor)
    return asset
  }

  static async reserveReturningImages(zine: Zine, document: FanzineDocument, editor = 'legacy') {
    if (!zine.publication?.document) return
    // Undo reuses the saved asset URL, so these images have no new upload reservation.
    const incoming = new Set(document.referencedAssetIds())
    const returning = zine.publication.snapshotOnlyImages(zine).filter((hash) => incoming.has(hash))
    if (!returning.length) return

    await ZineAsset.writeTransaction(async (trx) => {
      const assets = await ZineAsset.#filesFor(zine, trx)
        .select('zine_assets.id')
        .whereIn('zine_assets.sha256', returning)
        .whereNull('zine_assets.released_at')
      if (!assets.length) return
      const now = DateTime.now().toSQL()
      await trx
        .table('zine_asset_reservations')
        .multiInsert(assets.map(({ id }) => ({ asset_id: id, editor, created_at: now })))
        .onConflict(['asset_id', 'editor'])
        .merge(['created_at'])
    })
  }

  static async verifyDocument(
    user: User,
    document: FanzineDocument,
    client: TransactionClientContract,
    missingImageMessage: string,
    editor?: string,
    previous?: Zine
  ) {
    const hashes = [...document.referencedAssetIds()]
    const query = previous
      ? ZineAsset.#filesFor(previous, client).select(
          'zine_assets.id',
          'zine_assets.bytes',
          'zine_assets.natural_width',
          'zine_assets.natural_height',
          'zine_assets.released_at'
        )
      : ZineAsset.query({ client }).where('userId', user.id)
    const assets = hashes.length ? await query.whereIn('zine_assets.sha256', hashes) : []
    const verified = document.withVerifiedAssets(assets, missingImageMessage)
    // An unrelated legacy rename must not claim a pending duplicate in another draft.
    const claimed = assets.filter(
      (asset) => editor || !Object.hasOwn(previous?.document.assets ?? {}, asset.sha256)
    )
    if (claimed.length) {
      await client
        .from('zine_asset_reservations')
        .where('editor', editor ?? 'legacy')
        .whereIn(
          'asset_id',
          claimed.map((a) => a.id)
        )
        .delete()
    }
    const released = assets.filter((asset) => asset.releasedAt)
    if (released.length) {
      await ZineAsset.query({ client })
        .where('userId', user.id)
        .whereIn(
          'id',
          released.map((a) => a.id)
        )
        .update({ releasedAt: null })
    }
    return { verified, reactivated: released.length > 0 }
  }

  static async summarizeOrphansBefore(cutoffs: ImagePruningCutoffs) {
    // Maintenance spans all users. Match both the owner and the hash in either kind of document.
    const [row] = await db.rawQuery(
      `WITH files AS (${AGED_FILES}), referenced AS MATERIALIZED (
        SELECT z.user_id, z.id AS zine_id, image.key AS sha256 FROM zines z, json_each(z.document, '$.assets') image
        UNION ALL
        SELECT p.user_id, p.zine_id, image.key FROM zine_publications p, json_each(p.document, '$.assets') image
      )
      SELECT COUNT(*) AS total_count, COALESCE(SUM(bytes), 0) AS total_bytes FROM (
        SELECT bytes FROM zine_asset_deletions
        UNION ALL SELECT bytes FROM (${UNUSED_FILES})
        UNION ALL
        SELECT a.bytes
        FROM zine_assets a LEFT JOIN referenced r ON r.user_id = a.user_id AND r.sha256 = a.sha256
        WHERE COALESCE(a.released_at, a.created_at) < :cutoff AND r.sha256 IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM zine_asset_reservations r WHERE r.asset_id = a.id AND r.created_at >= :reservationCutoff
          )
          AND NOT EXISTS (
            SELECT 1 FROM zine_asset_files f
            WHERE f.user_id = a.user_id AND f.sha256 = a.sha256
              AND COALESCE(f.updated_at, f.created_at) >= :cutoff
          )
      )`,
      cutoffs
    )
    return { count: Number(row.total_count), totalBytes: Number(row.total_bytes) }
  }

  static async pruneOwnedFiles(cutoffs: ImagePruningCutoffs, limit: number) {
    let afterId: number | undefined = 0
    while (afterId !== undefined) {
      // Global maintenance. Bound the reference scan, including batches with no orphans.
      const candidates = await db
        .from('zine_asset_files')
        .select('id')
        .where('id', '>', afterId)
        .orderBy('id')
        .limit(limit)
      if (!candidates.length) return
      // Only a full batch can have a successor.
      afterId = candidates[limit - 1]?.id
      const unused: { id: number }[] = await db.rawQuery(UNUSED_FILE_BATCH, {
        ...cutoffs,
        ids: JSON.stringify(candidates.map(({ id }) => id)),
      })
      if (!unused.length) continue

      // Recheck only this batch under the lock in case an editor restored a file.
      await ZineAsset.writeTransaction(async (trx) => {
        const files: { id: number; storage_key: string; bytes: number }[] = await trx.rawQuery(
          UNUSED_FILE_BATCH,
          { ...cutoffs, ids: JSON.stringify(unused.map(({ id }) => id)) }
        )
        if (!files.length) return
        await trx
          .table('zine_asset_deletions')
          .multiInsert(files.map(({ storage_key, bytes }) => ({ storage_key, bytes })))
        await trx
          .from('zine_asset_files')
          .whereIn(
            'id',
            files.map(({ id }) => id)
          )
          .delete()
      })
    }
  }

  static async pruneBatch(cutoff: DateTime, afterId: number, limit: number) {
    // Global maintenance. Recheck references and remove rows atomically before deleting their
    // unique files. Only inspect documents of users in this batch.
    const candidates = await ZineAsset.query()
      .select('id')
      .where('id', '>', afterId)
      .where('createdAt', '<', cutoff.toSQL()!)
      .orderBy('id', 'asc')
      .limit(limit)
    const lastId = candidates.at(-1)?.id
    if (!lastId) return null

    const ids = candidates.map(({ id }) => id)
    await db.transaction(async (trx) => {
      // Maintenance spans all users but is restricted to this batch, including the owner lookup.
      const removed: { storage_key: string; bytes: number }[] = await trx.rawQuery(
        `WITH candidates AS MATERIALIZED (SELECT value AS id FROM json_each(?)),
        owners AS MATERIALIZED (
          SELECT DISTINCT user_id FROM zine_assets WHERE id IN candidates
        ), referenced AS MATERIALIZED (
          SELECT z.user_id, image.key AS sha256 FROM zines z, json_each(z.document, '$.assets') image
          WHERE z.user_id IN owners
          UNION
          SELECT p.user_id, image.key FROM zine_publications p, json_each(p.document, '$.assets') image
          WHERE p.user_id IN owners
        )
        DELETE FROM zine_assets
        WHERE id IN candidates AND COALESCE(released_at, created_at) < ?
          AND NOT EXISTS (SELECT 1 FROM zine_asset_reservations WHERE asset_id = zine_assets.id)
          AND NOT EXISTS (
            SELECT 1 FROM zine_asset_files f
            WHERE f.user_id = zine_assets.user_id AND f.sha256 = zine_assets.sha256
          )
          AND (user_id, sha256) NOT IN referenced
        RETURNING storage_key, bytes`,
        [JSON.stringify(ids), cutoff.toSQL()!]
      )
      if (removed.length) {
        await trx.table('zine_asset_deletions').multiInsert(removed)
      }
    })
    return lastId
  }

  static async expireReservationsBefore(cutoff: DateTime) {
    // Abandoned editor reservations expire for all accounts.
    await db.from('zine_asset_reservations').where('created_at', '<', cutoff.toSQL()!).delete()
  }

  static async nextDeletionBatch(
    afterKey: string,
    limit: number
  ): Promise<{ storage_key: string; bytes: number }[]> {
    // Global cleanup includes files left by failed or interrupted runs. Keys are never reused.
    return db
      .from('zine_asset_deletions')
      .where('storage_key', '>', afterKey)
      .orderBy('storage_key')
      .limit(limit)
  }

  static async completeDeletions(storageKeys: string[]) {
    if (!storageKeys.length) return
    await db.from('zine_asset_deletions').whereIn('storage_key', storageKeys).delete()
  }
}
