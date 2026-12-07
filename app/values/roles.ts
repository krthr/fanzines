export const Roles = {
  ADMIN: 'admin',
} as const

export type RoleName = (typeof Roles)[keyof typeof Roles]
