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
    const graceHours = Math.max(0, Number.isFinite(this.graceHours) ? this.graceHours : 24)
    const cutoff = DateTime.now().minus({ hours: graceHours })

    let orphanCount = 0
    let deletedCount = 0
    let reclaimedBytes = 0
    const failedKeys: string[] = []

    if (this.dryRun) {
      const totals = await ZineAsset.summarizeOrphansBefore(cutoff)
      orphanCount = totals.count
      reclaimedBytes = totals.totalBytes
    } else {
      const disk = drive.use()
      const referenced = await ZineAsset.loadReferencedKeys()
      let lastId = 0

      while (true) {
        const batch = await ZineAsset.listCreatedBeforeBatch(cutoff, lastId, PRUNE_BATCH_SIZE)
        if (batch.length === 0) break

        for (const asset of batch) {
          lastId = asset.id
          if (referenced.has(`${asset.userId}:${asset.sha256}`)) continue

          orphanCount += 1
          try {
            const removed = await ZineAsset.deleteIfCreatedBefore(asset.id, cutoff)
            if (!removed) continue

            if (await disk.exists(asset.storageKey)) {
              await disk.delete(asset.storageKey)
            }
            deletedCount += 1
            reclaimedBytes += asset.bytes
          } catch {
            failedKeys.push(asset.storageKey)
          }
        }

        if (batch.length < PRUNE_BATCH_SIZE) break
      }
    }

    const summary = {
      dryRun: this.dryRun === true,
      graceHours,
      orphanCount,
      deletedCount,
      reclaimedBytes,
      failedCount: failedKeys.length,
    }

    if (this.json) {
      this.logger.log(JSON.stringify(summary))
      if (failedKeys.length > 0) {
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
    if (failedKeys.length > 0) {
      this.logger.error(`Failed to prune ${failedKeys.length} asset(s)`)
      this.exitCode = 1
    }
  }
}
