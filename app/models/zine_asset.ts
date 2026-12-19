import { DateTime } from 'luxon'
import { belongsTo } from '@adonisjs/lucid/orm'
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { ZineAssetSchema } from '#database/schema'
import type { ImagePruningCutoffs } from '../../types/fanzine.js'
import User from '#models/user'
import Zine from '#models/zine'
import ZinePublication from '#models/zine_publication'
import ZineImage from '#fanzine/zine_image'
import FanzineDocument from '#fanzine/fanzine_document'
import InvalidZinePayloadException from '#exceptions/invalid_zine_payload_exception'
import type ImagePayload from '#fanzine/image_payload'
import ZineQuotaExceededException from '#exceptions/zine_quota_exceeded_exception'

// UNION counts a draft and its retained snapshot as one project, even after unpublishing.
const PROJECT_IMAGES = `
  SELECT z.id AS zine_id, image.key AS sha256
  FROM zines z, json_each(z.document, '$.assets') image WHERE z.user_id = (SELECT id FROM owner)
  UNION
  SELECT p.zine_id, image.key AS sha256
  FROM zine_publications p, json_each(p.document, '$.assets') image WHERE p.user_id = (SELECT id FROM owner)
`

const SHARED_IMAGES = `
  SELECT p.* FROM projects p JOIN zines z ON z.id = p.zine_id
  WHERE z.owned_images_at IS NULL AND NOT EXISTS (
    SELECT 1 FROM zine_asset_files f
    WHERE f.user_id = z.user_id AND f.zine_id = p.zine_id AND f.sha256 = p.sha256
  )
`

// Each file contributes once, whether committed, reserved by several editors, or both.
// Only legacy references without a file share an account original during transition.
const IMAGE_USAGE = `
  projects AS MATERIALIZED (${PROJECT_IMAGES}),
  shared AS (${SHARED_IMAGES}),
  originals AS (
    SELECT s.zine_id, a.bytes,
      COUNT(s.zine_id) OVER (PARTITION BY a.id)
        + EXISTS (SELECT 1 FROM zine_asset_reservations r WHERE r.asset_id = a.id) AS projects,
      ROW_NUMBER() OVER (PARTITION BY a.id) AS position
    FROM zine_assets a LEFT JOIN shared s ON s.sha256 = a.sha256
    WHERE a.user_id = (SELECT id FROM owner) AND a.storage_key IS NOT NULL AND a.released_at IS NULL
  ), usage AS (
    SELECT zine_id, bytes, projects, position FROM originals
    UNION ALL
    SELECT p.zine_id, a.bytes, 1, 1
    FROM zine_asset_files f
    JOIN zine_assets a ON a.user_id = f.user_id AND a.sha256 = f.sha256
    LEFT JOIN projects p ON p.zine_id = f.zine_id AND p.sha256 = f.sha256
    WHERE f.user_id = (SELECT id FROM owner) AND (p.zine_id IS NOT NULL OR EXISTS (
      SELECT 1 FROM zine_asset_file_reservations r WHERE r.file_id = f.id
    ))
  )
`

const TOTAL_BYTES = `${IMAGE_USAGE} SELECT COALESCE(SUM(bytes), 0) AS total FROM usage WHERE position = 1`

// Global maintenance. Each file has its own grace period and reservations.
const AGED_FILES = `
  SELECT * FROM zine_asset_files WHERE COALESCE(updated_at, created_at) < :cutoff
`

const UNUSED_FILES = `
  SELECT f.id, f.storage_key, a.bytes
  FROM files f
  JOIN zine_assets a ON a.user_id = f.user_id AND a.sha256 = f.sha256
  LEFT JOIN referenced r ON r.user_id = f.user_id AND r.zine_id = f.zine_id AND r.sha256 = f.sha256
  WHERE r.zine_id IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM zine_asset_file_reservations
      WHERE file_id = f.id AND created_at >= :reservationCutoff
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
      .where((scope) =>
        scope
          .whereNotNull('f.id')
          .orWhere((legacy) =>
            legacy.whereNull('z.owned_images_at').whereNotNull('zine_assets.storage_key')
          )
      )
      .select('zine_assets.sha256', 'zine_assets.mime_type')
      .select((client ?? db).raw('COALESCE(f.storage_key, zine_assets.storage_key) AS storage_key'))
  }

  static async referencedFile(source: Zine | ZinePublication, sha256: string) {
    if (!source.referencesAsset(sha256)) return null
    const asset = await ZineAsset.#filesFor(source).where('zine_assets.sha256', sha256).first()
    if (!asset?.storageKey) return null
    return { storageKey: asset.storageKey, mimeType: asset.mimeType }
  }

  static async draftFiles(zine: Zine, missingImageMessage: string) {
    const hashes = FanzineDocument.parse(zine.document).referencedAssetIds()
    if (!hashes.length) return []
    const assets = await ZineAsset.#filesFor(zine).whereIn('zine_assets.sha256', [...hashes])
    if (assets.length !== hashes.length) throw new InvalidZinePayloadException(missingImageMessage)
    return Promise.all(
      assets.map(async ({ storageKey, sha256 }) => {
        if (!storageKey || !(await drive.use().exists(storageKey))) {
          throw new InvalidZinePayloadException(missingImageMessage)
        }
        return { storageKey, sha256 }
      })
    )
  }

  static async signedUrlsFor(source: Zine | ZinePublication) {
    const urls: Record<string, string> = {}
    if (!ZineImage.usesR2) return urls

    const hashes = FanzineDocument.storedAssetIds(source.document)
    if (!hashes.length) return urls

    const assets = await ZineAsset.#filesFor(source).whereIn('zine_assets.sha256', hashes)
    await Promise.all(
      assets.map(async (asset) => {
        if (!asset.storageKey) return
        const url = await new ZineImage(asset.storageKey, asset.mimeType).signedUrl()
        if (url) urls[asset.sha256] = url
      })
    )
    return urls
  }

  static async storageForUser(userId: number) {
    const rows: { zine_id: number | null; exclusive: number; shared: number; charged: number }[] =
      await db.rawQuery(
        `WITH owner(id) AS (SELECT ?), ${IMAGE_USAGE}
      SELECT zine_id,
        SUM(CASE WHEN projects <= 1 THEN bytes ELSE 0 END) AS exclusive,
        SUM(CASE WHEN projects > 1 THEN bytes ELSE 0 END) AS shared,
        SUM(CASE WHEN position = 1 THEN bytes ELSE 0 END) AS charged
      FROM usage GROUP BY zine_id`,
        [userId]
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

  static async releaseUnused(userId: number, removed: string[], trx: TransactionClientContract) {
    if (!removed.length) return

    // Only the references just removed can release space. Unrelated pending uploads stay charged.
    await ZineAsset.query({ client: trx })
      .where('userId', userId)
      .whereNotNull('storageKey')
      .whereIn('sha256', removed)
      .whereNotExists((query) =>
        query.from('zine_asset_reservations').whereColumn('asset_id', 'zine_assets.id')
      )
      .whereRaw(
        `sha256 NOT IN (
        WITH owner(id) AS (SELECT ?), projects AS (${PROJECT_IMAGES}), shared AS (${SHARED_IMAGES})
        SELECT sha256 FROM shared
      )`,
        [userId]
      )
      .update({ releasedAt: DateTime.now().toSQL() })
  }

  // Correlate the admin directory total to each user in the requested page.
  static adminStorageTotal() {
    return db.raw(`(WITH owner(id) AS (SELECT users.id), ${TOTAL_BYTES}) AS usedBytes`)
  }

  static async totalBytesForUser(
    userId: number,
    client?: TransactionClientContract
  ): Promise<number> {
    const [row] = await (client ?? db).rawQuery(`WITH owner(id) AS (SELECT ?), ${TOTAL_BYTES}`, [
      userId,
    ])
    return Number(row.total)
  }

  static async checkSpace(
    user: User,
    before: number,
    message: string,
    client: TransactionClientContract
  ) {
    const used = await ZineAsset.totalBytesForUser(user.id, client)
    if (used <= before) return
    const limits = await user.limits(client)
    if (used > limits.maxAssetBytes) {
      throw new ZineQuotaExceededException(message, !limits.isPro, 'images')
    }
  }

  static async #legacyReferences(zine: Zine, client: TransactionClientContract) {
    if (zine.ownedImagesAt) return []
    const publication = await ZinePublication.query({ client })
      .where('userId', zine.userId)
      .where('zineId', zine.id)
      .first()
    return [
      ...FanzineDocument.storedAssetIds(zine.document),
      ...(publication ? FanzineDocument.storedAssetIds(publication.document) : []),
    ]
  }

  static async reserveUpload(
    user: User,
    image: ImagePayload,
    editor: string,
    zineId: number | undefined,
    message: string,
    client: TransactionClientContract,
    uploaded?: ZineImage
  ) {
    const sha256 = image.sha256()
    const destination = Zine.query({ client }).where('userId', user.id)
    const zine = zineId
      ? await destination.where('id', zineId).firstOrFail()
      : await destination.where('handoffKey', editor).first()
    const files = client.from('zine_asset_files').where('user_id', user.id).where('sha256', sha256)
    const file = zine
      ? await files.where('zine_id', zine.id).first()
      : await files.where('creation_key', editor).first()

    // A lost first-save response can replay a completed upload. The creation
    // key is no longer an editor session and must not reserve the file again.
    if (!zineId && zine) {
      if (!file) throw new InvalidZinePayloadException()
      const asset = await ZineAsset.query({ client })
        .where('userId', user.id)
        .where('sha256', sha256)
        .firstOrFail()
      return { asset, created: false, key: file.storage_key as string }
    }
    const legacy = !file && zine ? await ZineAsset.#legacyReferences(zine, client) : []
    if (zine && legacy.includes(sha256)) {
      const original = await ZineAsset.query({ client })
        .where('userId', user.id)
        .where('sha256', sha256)
        .whereNotNull('storageKey')
        .first()
      if (original?.storageKey) {
        await client
          .table('zine_asset_reservations')
          .insert({
            asset_id: original.id,
            editor: `${zine.id}:${editor}`,
            created_at: DateTime.now().toSQL(),
          })
          .onConflict(['asset_id', 'editor'])
          .merge(['created_at'])
        return { asset: original, created: false, key: original.storageKey }
      }
    }
    const before = await ZineAsset.totalBytesForUser(user.id, client)
    if (!file && !uploaded) {
      const limits = await user.limits(client)
      if (before + image.byteLength() > limits.maxAssetBytes) {
        throw new ZineQuotaExceededException(message, !limits.isPro, 'images')
      }
      return null
    }
    // Share only immutable metadata. A matching digest never supplies a storage key.
    const dims = image.dimensions()
    const asset = await ZineAsset.firstOrCreate(
      { userId: user.id, sha256 },
      {
        storageKey: null,
        mimeType: image.mimeType(),
        bytes: image.byteLength(),
        naturalWidth: dims?.width ?? null,
        naturalHeight: dims?.height ?? null,
      },
      { client }
    )
    const now = DateTime.now().toSQL()
    let fileId: number = file?.id
    const key: string = file?.storage_key ?? uploaded!.key
    if (!file) {
      const [id] = await client.table('zine_asset_files').insert({
        user_id: user.id,
        zine_id: zine?.id ?? null,
        creation_key: zine ? null : editor,
        sha256,
        storage_key: key,
        created_at: now,
      })
      fileId = id
    }
    await client
      .table('zine_asset_file_reservations')
      .insert({ file_id: fileId, editor, created_at: now })
      .onConflict(['file_id', 'editor'])
      .merge(['created_at'])
    await ZineAsset.checkSpace(user, before, message, client)
    return { asset, created: !file, key }
  }

  // Check new originals outside the SQLite write lock. The transaction verifies
  // their destination again in case a reservation expired during storage I/O.
  static async checkUploads(
    userId: number,
    document: FanzineDocument,
    missingImageMessage: string,
    creationKey?: string,
    previous?: Zine
  ) {
    const hashes = document
      .referencedAssetIds()
      .filter((hash) => !Object.hasOwn(previous?.document.assets ?? {}, hash))
    if (!hashes.length) return
    const query = db.from('zine_asset_files').where('user_id', userId).whereIn('sha256', hashes)
    if (previous) query.where('zine_id', previous.id)
    else if (creationKey) query.where('creation_key', creationKey)
    else throw new InvalidZinePayloadException(missingImageMessage)
    const files = await query.select('storage_key')
    await Promise.all(
      files.map(async ({ storage_key }) => {
        if (!(await drive.use().exists(storage_key)))
          throw new InvalidZinePayloadException(missingImageMessage)
      })
    )
  }

  static async verifyDocument(
    zine: Zine,
    document: FanzineDocument,
    client: TransactionClientContract,
    missingImageMessage: string,
    editor?: string
  ) {
    const hashes = [...document.referencedAssetIds()]
    if (zine.handoffKey && zine.handoffKey === editor) {
      await client
        .from('zine_asset_files')
        .where('user_id', zine.userId)
        .where('creation_key', editor)
        .update({ zine_id: zine.id, creation_key: null })
    }
    const previous = await ZineAsset.#legacyReferences(zine, client)
    const legacyEditor = `${zine.id}:${editor}`
    const assets = hashes.length
      ? await ZineAsset.#filesFor(zine, client)
          .select('zine_assets.bytes', 'zine_assets.natural_width', 'zine_assets.natural_height')
          .whereIn('zine_assets.sha256', hashes)
          .where((scope) =>
            scope
              .whereNotNull('f.id')
              .orWhereIn('zine_assets.sha256', previous)
              .orWhereExists((reservation) =>
                reservation
                  .from('zine_asset_reservations')
                  .whereColumn('asset_id', 'zine_assets.id')
                  .where('editor', legacyEditor)
              )
          )
      : []
    const verified = document.withVerifiedAssets(assets, missingImageMessage)
    if (editor && !zine.ownedImagesAt) {
      await client
        .from('zine_asset_reservations')
        .where('editor', legacyEditor)
        .whereIn(
          'asset_id',
          client
            .from('zine_assets')
            .select('id')
            .where('user_id', zine.userId)
            .whereIn('sha256', hashes)
        )
        .delete()
    }
    if (editor) {
      await client
        .from('zine_asset_file_reservations')
        .where('editor', editor)
        .whereIn(
          'file_id',
          client
            .from('zine_asset_files')
            .select('id')
            .where('user_id', zine.userId)
            .where('zine_id', zine.id)
        )
        .delete()
    }
    return verified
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
        WHERE a.storage_key IS NOT NULL AND COALESCE(a.released_at, a.created_at) < :cutoff AND r.sha256 IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM zine_asset_reservations r WHERE r.asset_id = a.id AND r.created_at >= :reservationCutoff
          )
          AND NOT EXISTS (
            SELECT 1 FROM zine_asset_files f
            WHERE f.user_id = a.user_id AND f.sha256 = a.sha256
              AND (COALESCE(f.updated_at, f.created_at) >= :cutoff OR EXISTS (
                SELECT 1 FROM zine_asset_file_reservations live
                WHERE live.file_id = f.id AND live.created_at >= :reservationCutoff
              ))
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
      const removed: { storage_key: string | null; bytes: number }[] = await trx.rawQuery(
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
      const originals = removed.filter(({ storage_key }) => storage_key)
      if (originals.length) {
        await trx.table('zine_asset_deletions').multiInsert(originals)
      }
    })
    return lastId
  }

  static async expireReservationsBefore(cutoff: DateTime) {
    // Abandoned editor reservations expire for all accounts.
    await db.from('zine_asset_file_reservations').where('created_at', '<', cutoff.toSQL()!).delete()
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
