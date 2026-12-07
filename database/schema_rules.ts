import { type SchemaRules } from '@adonisjs/lucid/types/schema_generator'

export default {
  tables: {
    roles: {
      columns: {
        permissions: {
          tsType: 'string[]',
          decorators: [{ name: '@column' }],
        },
      },
    },
  },
} satisfies SchemaRules
