import vine from '@vinejs/vine'

export const createBillingCheckoutValidator = vine.create({
  plan: vine.enum(['annual', 'once'] as const),
})
