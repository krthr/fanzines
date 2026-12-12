import string from '@adonisjs/core/helpers/string'
import { BaseTransformer } from '@adonisjs/core/transformers'
import type ZineAsset from '#models/zine_asset'

export default class LibraryQuotaTransformer extends BaseTransformer<{
  usedZines: number
  usedBytes: number
  storage: Awaited<ReturnType<typeof ZineAsset.storageForUser>>
}> {
  toObject() {
    const { usedZines, usedBytes, storage } = this.resource
    const projects: Record<number, { reclaimable: string; shared: string | null }> = {}
    let pending = null
    for (const row of storage) {
      if (row.zine_id === null) {
        pending = string.bytes.format(row.exclusive)
        continue
      }
      projects[row.zine_id] = {
        reclaimable: string.bytes.format(row.exclusive) ?? '0 B',
        shared: row.shared ? string.bytes.format(row.shared) : null,
      }
    }
    return {
      usedZines,
      usedBytes: { raw: usedBytes, formatted: string.bytes.format(usedBytes) ?? '0 B' },
      projects,
      pending,
    }
  }
}
