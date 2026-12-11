import vine from '@vinejs/vine'
import { MAX_MODERATION_REASON_LENGTH } from '#values/zine_limits'

export const moderateZineValidator = vine.create({
  action: vine.enum(['take_down', 'restore'] as const),
  reason: vine.string().trim().maxLength(MAX_MODERATION_REASON_LENGTH).nullable().optional(),
})
