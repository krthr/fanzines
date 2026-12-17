import vine from '@vinejs/vine'
import { LOCALES } from '#values/locales'

export const redirectSocialAuthValidator = vine.create({
  next: vine.enum(['editor', 'zines'] as const).optional(),
  plan: vine.enum(['annual', 'once'] as const).optional(),
  locale: vine.enum(LOCALES.map(({ code }) => code)).optional(),
})
