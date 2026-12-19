import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'zine_asset_files'

  async up() {
    // Metadata can exist without a shared original. SQLite's native ALTER preserves
    // both child tables, which would cascade on a table rebuild.
    this.schema.raw('ALTER TABLE zine_assets ALTER COLUMN storage_key DROP NOT NULL')
    this.schema.alterTable(this.tableName, (table) => {
      table.string('creation_key', 36).nullable()
      table.unique(['user_id', 'creation_key', 'sha256'])
    })
    this.schema.createTable('zine_asset_file_reservations', (table) => {
      table.increments('id')
      table
        .integer('file_id')
        .unsigned()
        .notNullable()
        .references('zine_asset_files.id')
        .onDelete('CASCADE')
      table.string('editor', 36).notNullable()
      table.timestamp('created_at').notNullable().index()
      table.unique(['file_id', 'editor'])
    })
  }

  async down() {
    // The old application requires a shared original for every metadata row.
    // Refuse to roll back over independent uploads without restoring those originals.
    this.schema.raw('ALTER TABLE zine_assets ALTER COLUMN storage_key SET NOT NULL')
    this.schema.dropTable('zine_asset_file_reservations')
    this.schema.alterTable(this.tableName, (table) => {
      table.dropUnique(['user_id', 'creation_key', 'sha256'])
      table.dropColumn('creation_key')
    })
  }
}
