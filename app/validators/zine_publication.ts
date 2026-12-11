import vine from '@vinejs/vine'
import {
  MAX_AUTHOR_NAME_LENGTH,
  MAX_DESCRIPTION_LENGTH,
  MAX_TITLE_LENGTH,
} from '#values/zine_limits'

export const publishZineValidator = vine.create({
  title: vine.string().trim().maxLength(MAX_TITLE_LENGTH).nullable().optional(),
  description: vine.string().trim().maxLength(MAX_DESCRIPTION_LENGTH).nullable().optional(),
  authorName: vine.string().trim().maxLength(MAX_AUTHOR_NAME_LENGTH).nullable().optional(),
  allowDownloadFanzine: vine.boolean().optional(),
  cover: vine
    .file({
      size: '2mb',
      extnames: ['webp', 'png'],
    })
    .optional(),
  ogImage: vine
    .file({
      size: '2mb',
      extnames: ['png', 'jpg', 'jpeg'],
    })
    .optional(),
})

export const updateZinePublicationValidator = vine.create({
  title: vine.string().trim().maxLength(MAX_TITLE_LENGTH).nullable().optional(),
  description: vine.string().trim().maxLength(MAX_DESCRIPTION_LENGTH).nullable().optional(),
  authorName: vine.string().trim().maxLength(MAX_AUTHOR_NAME_LENGTH).nullable().optional(),
  allowDownloadFanzine: vine.boolean().optional(),
})
