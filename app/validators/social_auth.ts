import vine from '@vinejs/vine'

export const redirectSocialAuthValidator = vine.create({
  next: vine.enum(['editor', 'zines'] as const).optional(),
  locale: vine.enum(['es', 'en', 'fr', 'pt-br'] as const).optional(),
})
