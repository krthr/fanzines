import string from '@adonisjs/core/helpers/string'
import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import i18nManager from '@adonisjs/i18n/services/main'
import logger from '@adonisjs/core/services/logger'
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'
import FanzineDocument from '#fanzine/fanzine_document'
import ZineQuotaExceededException from '#exceptions/zine_quota_exceeded_exception'
import Zine from '#models/zine'
import ZinePolicy from '#policies/zine_policy'
import { duplicateZineValidator } from '#validators/zine'
import { LOCALE_BY_CODE, type AppLocale } from '#values/locales'
import { MAX_TITLE_LENGTH } from '#values/zine_limits'

export default class ZineDuplicatesController {
  async store({ auth, bouncer, i18n, params, request, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const source = await user.related('zines').query().where('id', params.id).firstOrFail()

    await bouncer.with(ZinePolicy).authorize('view', source)
    await bouncer.with(ZinePolicy).authorize('create')

    const { locale } = await request.validateUsing(duplicateZineValidator)
    const uiI18n = locale ? i18nManager.locale(locale) : i18n

    const [currentCount, limits] = await Promise.all([Zine.countForUser(user.id), user.limits()])
    if (currentCount >= limits.maxZines) {
      throw new ZineQuotaExceededException(
        uiI18n.t('zines.errors.maxZinesReached', { max: limits.maxZines })
      )
    }

    const copyI18n =
      source.locale && source.locale in LOCALE_BY_CODE
        ? i18nManager.locale(source.locale as AppLocale)
        : uiI18n
    const baseTitle = source.title.trim() || copyI18n.t('zines.untitled')
    const copyTitle = copyI18n
      .t('zines.copyTitle', { title: baseTitle })
      .trim()
      .slice(0, MAX_TITLE_LENGTH)
    const clonedDoc = FanzineDocument.parse(source.document).withTitle(copyTitle)

    let copiedCoverKey: string | null = null
    if (source.coverKey) {
      const disk = drive.use()
      const exists = await disk.exists(source.coverKey)
      if (exists) {
        const ext = source.coverKey.split('.').pop() || 'webp'
        copiedCoverKey = `zine-covers/${user.id}/${string.uuid()}.${ext}`
        await disk.copy(source.coverKey, copiedCoverKey)
      }
    }

    await db.transaction(async (trx) => {
      if (copiedCoverKey) {
        const keyToClean = copiedCoverKey
        trx.after('rollback', async () => {
          try {
            await drive.use().delete(keyToClean)
          } catch (error) {
            logger.error({ err: error, key: keyToClean }, 'failed to rollback duplicated cover')
          }
        })
      }

      await source.assertCurrent(trx)
      const trxLimits = await user.limits(trx)
      if ((await Zine.countForUser(user.id, trx)) >= trxLimits.maxZines) {
        throw new ZineQuotaExceededException(
          uiI18n.t('zines.errors.maxZinesReached', { max: trxLimits.maxZines })
        )
      }

      await Zine.create(
        {
          userId: user.id,
          title: copyTitle,
          format: source.format,
          paperSize: source.paperSize,
          locale: source.locale,
          schemaVersion: source.schemaVersion,
          version: 1,
          document: clonedDoc.toValue(),
          elementCount: clonedDoc.elementCount(),
          filledPageCount: clonedDoc.filledPageCount(),
          coverKey: copiedCoverKey,
        },
        { client: trx }
      )
    })

    const posthog = await app.container.make('posthog')
    if (posthog) {
      posthog.capture({
        distinctId: String(user.id),
        event: 'zine_cloud_duplicated',
        properties: {
          app: 'fanzines',
          surface: 'server',
          format: source.format,
          paper_size: source.paperSize,
          has_cover: Boolean(copiedCoverKey),
        },
      })
    }

    session.flash('success', uiI18n.t('zines.flash.duplicated'))
    return response.redirect().back()
  }
}
