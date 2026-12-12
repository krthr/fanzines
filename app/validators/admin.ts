import vine from '@vinejs/vine'

export const listAdminUsersValidator = vine.create({
  q: vine.string().trim().maxLength(254).optional(),
  page: vine.number().positive().withoutDecimals().optional(),
})

export const listAdminZinesValidator = vine.create({
  q: vine.string().trim().maxLength(254).optional(),
  status: vine.enum(['all', 'draft', 'active', 'unpublished', 'taken_down'] as const).optional(),
  userId: vine.number().positive().withoutDecimals().optional(),
  page: vine.number().positive().withoutDecimals().optional(),
})
