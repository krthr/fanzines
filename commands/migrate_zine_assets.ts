// flow-allow cryptography.md: verify the SHA-256 hex identifiers required by the .fanzine format.
import { hash } from 'node:crypto'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'

const SOURCES = [
  ['zine_assets', 'storage_key'],
  ['zines', 'cover_key'],
  ['zine_publications', 'cover_key'],
  ['zine_publications', 'og_image_key'],
] as const

export default class MigrateZineAssets extends BaseCommand {
  static commandName = 'zines:migrate-assets-to-r2'
  static description = 'Verify local zine files against R2 and optionally copy missing objects'
  static options: CommandOptions = { startApp: true }

  @flags.boolean({ description: 'Copy missing files to R2 before verifying them' })
  declare copy?: boolean

  async *#files() {
    for (const [table, column] of SOURCES) {
      let afterId = 0
      while (true) {
        // Global maintenance across all owners, limited to keys still recorded in the database.
        const rows: { id: number; key: string; sha256?: string }[] = await db
          .from(table)
          .select('id', `${column} as key`)
          .if(table === 'zine_assets', (query) => query.select('sha256'))
          .whereNotNull(column)
          .where('id', '>', afterId)
          .orderBy('id')
          .limit(100)
        if (!rows.length) break

        yield* rows
        afterId = rows[rows.length - 1].id
      }
    }
  }

  async run() {
    const source = drive.use('fs')
    const destination = drive.use('r2')
    let copied = 0
    let verified = 0
    let pending = 0
    let failed = 0

    for await (const { key, sha256 } of this.#files()) {
      if (!(await source.exists(key))) {
        this.logger.error(`Missing local file ${key}`)
        failed++
        continue
      }

      const bytes = await source.getBytes(key)
      if (!bytes.length || (sha256 && hash('sha256', bytes, 'hex') !== sha256)) {
        this.logger.error(`Empty or corrupt local file ${key}`)
        failed++
        continue
      }

      if (!(await destination.exists(key))) {
        if (!this.copy) {
          pending++
          continue
        }

        // Even a concurrent migration must never overwrite an object.
        await destination.put(key, bytes, { visibility: 'private', IfNoneMatch: '*' })
        copied++
      }

      if (Buffer.compare(bytes, await destination.getBytes(key)) !== 0) {
        this.logger.error(`R2 contents differ for ${key}`)
        failed++
        continue
      }
      verified++
    }

    this.logger.info(`Copied ${copied}, verified ${verified}, pending ${pending}, failed ${failed}`)
    if (pending || failed) this.exitCode = 1
  }
}
