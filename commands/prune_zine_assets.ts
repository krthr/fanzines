import { DateTime } from 'luxon'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import db from '@adonisjs/lucid/services/db'
import drive from '@adonisjs/drive/services/main'
import ZineAsset from '#models/zine_asset'
import { DEFAULT_ORPHAN_GRACE_HOURS } from '#values/zine_limits'

const PRUNE_BATCH_SIZE = 100

export default class PruneZineAssets extends BaseCommand {
  static commandName = 'zines:prune-assets'
  static description = 'Delete unreferenced zine image assets older than the grace window'
  static options: CommandOptions = { startApp: true }

  @flags.number({
    description: 'Hours to keep newly uploaded unreferenced assets before pruning',
    default: DEFAULT_ORPHAN_GRACE_HOURS,
  })
  declare graceHours: number

  @flags.boolean({ description: 'Report orphaned assets without deleting them' })
  declare dryRun?: boolean

  @flags.boolean({ description: 'Emit machine-readable JSON summary to stdout' })
  declare json?: boolean

  async run() {
    const graceHours = Math.max(0, Number.isFinite(this.graceHours) ? this.graceHours : 24)
    const cutoff = DateTime.now().minus({ hours: graceHours })

    let orphanCount = 0
    let deletedCount = 0
    let reclaimedBytes = 0
    let failedCount = 0

    if (this.dryRun) {
      const totals = await ZineAsset.summarizeOrphansBefore(cutoff)
      orphanCount = totals.count
      reclaimedBytes = totals.totalBytes
    } else {
      // Abandoned editor reservations expire for all accounts at the same cutoff as uploads.
      await db.from('zine_asset_reservations').where('created_at', '<', cutoff.toSQL()!).delete()
      let lastId = 0
      while (true) {
        const nextId = await ZineAsset.pruneBatch(cutoff, lastId, PRUNE_BATCH_SIZE)
        if (!nextId) break
        lastId = nextId
      }

      const disk = drive.use()
      let afterKey = ''
      while (true) {
        // Global cleanup includes files left by failed or interrupted runs. Keys are never reused.
        const batch = await db
          .from('zine_asset_deletions')
          .where('storage_key', '>', afterKey)
          .orderBy('storage_key')
          .limit(PRUNE_BATCH_SIZE)
        if (!batch.length) break

        orphanCount += batch.length
        const completed: string[] = []
        for (const asset of batch) {
          afterKey = asset.storage_key
          try {
            if (await disk.exists(afterKey)) await disk.delete(afterKey)
            completed.push(afterKey)
            deletedCount += 1
            reclaimedBytes += Number(asset.bytes)
          } catch {
            failedCount += 1
          }
        }
        if (completed.length) {
          await db.from('zine_asset_deletions').whereIn('storage_key', completed).delete()
        }
      }
    }

    const summary = {
      dryRun: this.dryRun === true,
      graceHours,
      orphanCount,
      deletedCount,
      reclaimedBytes,
      failedCount,
    }

    if (this.json) {
      this.logger.log(JSON.stringify(summary))
      if (failedCount > 0) {
        this.exitCode = 1
      }
      return
    }

    if (this.dryRun) {
      this.logger.info(
        `Dry run: found ${summary.orphanCount} orphaned asset(s) (${summary.reclaimedBytes} bytes)`
      )
      return
    }

    this.logger.success(
      `Pruned ${summary.deletedCount} orphaned asset(s) (${summary.reclaimedBytes} bytes)`
    )
    if (failedCount > 0) {
      this.logger.error(`Failed to prune ${failedCount} asset(s)`)
      this.exitCode = 1
    }
  }
}
