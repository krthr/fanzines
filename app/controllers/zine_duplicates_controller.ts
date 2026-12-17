import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import FanzineDocument from '#fanzine/fanzine_document'
import ZineImage from '#fanzine/zine_image'
import RequestLocale from '#http/request_locale'
import ZineQuotaExceededException from '#exceptions/zine_quota_exceeded_exception'
import Zine from '#models/zine'
import ZinePolicy from '#policies/zine_policy'
import { zineLocaleValidator } from '#validators/zine'
import { MAX_TITLE_LENGTH } from '#values/zine_limits'

export default class ZineDuplicatesController {
  async store({ auth, bouncer, i18n, params, request, response, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const source = await user.related('zines').query().where('id', params.id).firstOrFail()

    await bouncer.with(ZinePolicy).authorize('view', source)
    await bouncer.with(ZinePolicy).authorize('create')

    const { locale } = await request.validateUsing(zineLocaleValidator)
    const uiI18n = locale ? new RequestLocale(locale).i18n() : i18n

    const [currentCount, limits] = await Promise.all([Zine.countForUser(user.id), user.limits()])
    if (currentCount >= limits.maxZines) {
      throw new ZineQuotaExceededException(
        uiI18n.t('zines.errors.maxZinesReached', { max: limits.maxZines }),
        !limits.isPro
      )
    }

    const copyI18n = RequestLocale.fromOptional(source.locale)?.i18n() ?? uiI18n
    const baseTitle = source.title.trim() || copyI18n.t('zines.untitled')
    const copyTitle = copyI18n
      .t('zines.copyTitle', { title: baseTitle })
      .trim()
      .slice(0, MAX_TITLE_LENGTH)
    const clonedDoc = FanzineDocument.parse(source.document).withTitle(copyTitle)

    const copiedCoverKey = source.coverKey
      ? await new ZineImage(source.coverKey).copyForCover(user.id)
      : null

    await db.transaction(async (trx) => {
      if (copiedCoverKey) {
        const keyToClean = copiedCoverKey
        trx.after('rollback', () =>
          new ZineImage(keyToClean).deleteQuietly('failed to rollback duplicated cover')
        )
      }

      await source.assertCurrent(trx)
      const trxLimits = await user.limits(trx)
      if ((await Zine.countForUser(user.id, trx)) >= trxLimits.maxZines) {
        throw new ZineQuotaExceededException(
          uiI18n.t('zines.errors.maxZinesReached', { max: trxLimits.maxZines }),
          !trxLimits.isPro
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
    posthog?.capture({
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

    session.flash('success', uiI18n.t('zines.flash.duplicated'))
    return response.redirect().back()
  }
}
