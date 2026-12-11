import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'zine_draft_assets'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.integer('zine_id').unsigned().notNullable().references('zines.id').onDelete('CASCADE')
      table
        .integer('zine_asset_id')
        .unsigned()
        .notNullable()
        .references('zine_assets.id')
        .onDelete('CASCADE')
        .index()

      table.primary(['zine_id', 'zine_asset_id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
