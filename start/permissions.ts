import { definePermissions } from '@adonisplus/permissions'

export const permissions = definePermissions({
  admin: {
    access: 'Access administrative features',
  },
})

export type { PermissionKey } from '../types/permissions.js'
