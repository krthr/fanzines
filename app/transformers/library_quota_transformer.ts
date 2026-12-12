import string from '@adonisjs/core/helpers/string'
import { BaseTransformer } from '@adonisjs/core/transformers'
import type ZineAsset from '#models/zine_asset'

export default class LibraryQuotaTransformer extends BaseTransformer<{
  usedZines: number
  usedBytes: number
  storage: Awaited<ReturnType<typeof ZineAsset.storageForUser>>
}> {
  #size(raw: number) {
    return { raw, formatted: string.bytes.format(raw) ?? '0 B' }
  }

  toObject() {
    const { usedZines, usedBytes, storage } = this.resource
    const used = this.#size(usedBytes)
    const projects: Record<number, { reclaimable: typeof used; shared: typeof used | null }> = {}
    let pending = null
    for (const row of storage) {
      if (row.zine_id === null) {
        pending = this.#size(row.exclusive)
        continue
      }
      projects[row.zine_id] = {
        reclaimable: this.#size(row.exclusive),
        shared: row.shared ? this.#size(row.shared) : null,
      }
    }
    return {
      usedZines,
      usedBytes: used,
      projects,
      pending,
    }
  }
}
