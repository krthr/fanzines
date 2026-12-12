import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'zine_assets'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      // Existing uploads stay charged until a known last reference is removed or pruning runs.
      table.timestamp('released_at').nullable()
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('released_at')
    })
  }
}
