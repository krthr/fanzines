import vine from '@vinejs/vine'

export const uploadZineAssetValidator = vine.create({
  uploadSession: vine.string().uuid().optional(),
  file: vine.file({
    size: '15mb',
    extnames: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'],
  }),
})
