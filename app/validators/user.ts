import vine from '@vinejs/vine'

export const makeAdminValidator = vine.create({
  email: vine.string().trim().toLowerCase().email(),
})
