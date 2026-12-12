import vine from '@vinejs/vine'
import { LOCALES } from '#values/locales'
import FanzineDocument from '#fanzine/fanzine_document'
import { MAX_TITLE_LENGTH } from '#values/zine_limits'

const fanzineDocumentRule = vine.createRule((value, _options, field) => {
  try {
    field.mutate(FanzineDocument.parse(value), field)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The zine document is invalid'
    field.report(message, 'fanzineDocument', field)
  }
})

export const listZinesValidator = vine.create({
  upgradeId: vine.string().uuid().optional(),
  page: vine.number().positive().withoutDecimals().optional(),
  perPage: vine.number().range([1, 50]).withoutDecimals().optional(),
})

export const deleteZineValidator = vine.create({
  locale: vine.enum(LOCALES.map(({ code }) => code)).optional(),
})

export const duplicateZineValidator = vine.create({
  locale: vine.enum(LOCALES.map(({ code }) => code)).optional(),
})

export const createZineValidator = vine.create({
  uploadSession: vine.string().uuid().optional(),
  title: vine.string().trim().maxLength(MAX_TITLE_LENGTH).nullable().optional(),
  locale: vine.string().trim().maxLength(10).nullable().optional(),
  document: vine
    .any()
    .use(fanzineDocumentRule())
    .transform((value) => value as FanzineDocument),
  cover: vine
    .file({
      size: '2mb',
      extnames: ['webp', 'png'],
    })
    .optional(),
})

export const updateZineValidator = vine.create({
  uploadSession: vine.string().uuid().optional(),
  expectedVersion: vine.number().positive().withoutDecimals().optional(),
  title: vine.string().trim().maxLength(MAX_TITLE_LENGTH).nullable().optional(),
  locale: vine.string().trim().maxLength(10).nullable().optional(),
  uiLocale: vine.enum(LOCALES.map(({ code }) => code)).optional(),
  document: vine
    .any()
    .use(fanzineDocumentRule())
    .transform((value) => value as FanzineDocument)
    .optional(),
  cover: vine
    .file({
      size: '2mb',
      extnames: ['webp', 'png'],
    })
    .optional(),
})

export const listAdminZinesValidator = vine.create({
  q: vine.string().trim().maxLength(254).optional(),
  status: vine.enum(['all', 'draft', 'active', 'unpublished', 'taken_down'] as const).optional(),
  userId: vine.number().positive().withoutDecimals().optional(),
  page: vine.number().positive().withoutDecimals().optional(),
})
