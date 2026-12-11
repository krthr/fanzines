import { DateTime } from 'luxon'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import drive from '@adonisjs/drive/services/main'
import ZineAsset from '#models/zine_asset'
import { DEFAULT_ORPHAN_GRACE_HOURS } from '#values/zine_limits'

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

    const orphans = await ZineAsset.query()
      .withScopes((scopes) => scopes.orphanedBefore(cutoff))
      .orderBy('id', 'asc')

    let deletedCount = 0
    let reclaimedBytes = 0
    const failedKeys: string[] = []
    const disk = drive.use()

    if (!this.dryRun) {
      for (const asset of orphans) {
        try {
          const deleted = await ZineAsset.query()
            .where('id', asset.id)
            .withScopes((scopes) => scopes.orphanedBefore(cutoff))
            .delete()
          const affectedCount = Array.isArray(deleted) ? Number(deleted[0] ?? 0) : Number(deleted)
          if (affectedCount === 0) {
            continue
          }

          if (await disk.exists(asset.storageKey)) {
            await disk.delete(asset.storageKey)
          }
          deletedCount += 1
          reclaimedBytes += asset.bytes
        } catch {
          failedKeys.push(asset.storageKey)
        }
      }
    }

    const summary = {
      dryRun: this.dryRun === true,
      graceHours,
      orphanCount: orphans.length,
      deletedCount,
      reclaimedBytes: this.dryRun
        ? orphans.reduce((sum, asset) => sum + asset.bytes, 0)
        : reclaimedBytes,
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
