import { DateTime } from 'luxon'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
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
    const graceHours = Math.max(
      0,
      Number.isFinite(this.graceHours) ? this.graceHours : DEFAULT_ORPHAN_GRACE_HOURS
    )
    const now = DateTime.now()
    const cutoff = now.minus({ hours: graceHours })
    // A shorter file grace period must not cancel an in-flight editor's reservation.
    const reservationCutoff = now.minus({ hours: Math.max(graceHours, DEFAULT_ORPHAN_GRACE_HOURS) })
    const cutoffs = { cutoff: cutoff.toSQL()!, reservationCutoff: reservationCutoff.toSQL()! }
    let orphanCount = 0
    let deletedCount = 0
    let reclaimedBytes = 0
    let failedCount = 0

    if (this.dryRun) {
      const totals = await ZineAsset.summarizeOrphansBefore(cutoffs)
      orphanCount = totals.count
      reclaimedBytes = totals.totalBytes
    } else {
      await ZineAsset.expireReservationsBefore(reservationCutoff)
      await ZineAsset.pruneOwnedFiles(cutoffs, PRUNE_BATCH_SIZE)
      for (
        let lastId: number | null = 0;
        (lastId = await ZineAsset.pruneBatch(cutoff, lastId, PRUNE_BATCH_SIZE));
      ) {}

      const disk = drive.use()
      for (let afterKey = ''; ;) {
        const batch = await ZineAsset.nextDeletionBatch(afterKey, PRUNE_BATCH_SIZE)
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
          } catch (error) {
            failedCount += 1
            this.logger.error(
              `Failed to delete asset ${afterKey}: ${error instanceof Error ? error.message : String(error)}`
            )
          }
        }
        await ZineAsset.completeDeletions(completed)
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
    } else if (this.dryRun) {
      this.logger.info(
        `Dry run: found ${summary.orphanCount} orphaned asset(s) (${summary.reclaimedBytes} bytes)`
      )
    } else {
      this.logger.success(
        `Pruned ${summary.deletedCount} orphaned asset(s) (${summary.reclaimedBytes} bytes)`
      )
      if (failedCount > 0) this.logger.error(`Failed to prune ${failedCount} asset(s)`)
    }
    if (failedCount > 0) this.exitCode = 1
  }
}
