import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'zine_publication_assets'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table
        .integer('zine_publication_id')
        .unsigned()
        .notNullable()
        .references('zine_publications.id')
        .onDelete('CASCADE')
      table
        .integer('zine_asset_id')
        .unsigned()
        .notNullable()
        .references('zine_assets.id')
        .onDelete('CASCADE')
        .index()

      table.primary(['zine_publication_id', 'zine_asset_id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
